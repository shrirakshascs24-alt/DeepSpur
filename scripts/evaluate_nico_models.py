"""
DeepSpur - NICO++ Comprehensive Evaluation Pipeline
===================================================
Evaluates Baseline ResNet-50, Corrected ResNet-50, and ResNet50+EfficientNet-B0 Fusion
on the held-out NICO++ test split (1,500 images), distinguishing seen and unseen contexts.

Generates:
- results/nico_plus/test_metrics.json
- results/nico_plus/category_metrics.csv
- results/nico_plus/context_metrics.csv
- results/nico_plus/confusion_matrices/ (plots & matrices)
"""

import os
import sys
import json
import time
from pathlib import Path
from typing import Dict, List, Any

import torch
import torch.nn as nn
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from PIL import Image
from torchvision import transforms
from torchvision.models import resnet50

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.append(str(PROJECT_ROOT))

from models.resnet import BaselineResNet50
from models.fusion import ResNet50EfficientNetFusion

torch.manual_seed(42)
device = torch.device("cpu")
torch.set_num_threads(min(8, os.cpu_count() or 4))

eval_transform = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225])
])


def load_model_for_eval(model_type: str, ckpt_path: Path, num_classes: int = 10) -> nn.Module:
    if model_type == "fusion":
        model = ResNet50EfficientNetFusion(num_classes=num_classes, pretrained=False)
    else:
        model = BaselineResNet50(num_classes=num_classes, pretrained=False)

    sd = torch.load(ckpt_path, map_location=device, weights_only=True)
    if isinstance(sd, dict) and "model_state_dict" in sd:
        sd = sd["model_state_dict"]
    clean_sd = {k.replace("module.", ""): v for k, v in sd.items()}
    if any(k.startswith("conv1.") or k.startswith("fc.") for k in clean_sd):
        clean_sd = {f"model.{k}": v for k, v in clean_sd.items()}
    model.load_state_dict(clean_sd, strict=False)
    model.to(device)
    model.eval()
    return model


def compute_metrics(y_true: np.ndarray, y_pred: np.ndarray, num_classes: int = 10) -> Dict[str, float]:
    """Computes overall accuracy, macro precision, recall, and F1."""
    acc = float((y_true == y_pred).mean())

    precisions = []
    recalls = []
    f1s = []

    for c in range(num_classes):
        tp = int(((y_pred == c) & (y_true == c)).sum())
        fp = int(((y_pred == c) & (y_true != c)).sum())
        fn = int(((y_pred != c) & (y_true == c)).sum())

        p = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        r = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = 2 * p * r / (p + r) if (p + r) > 0 else 0.0

        precisions.append(p)
        recalls.append(r)
        f1s.append(f1)

    return {
        "accuracy": round(acc * 100, 2),
        "macro_precision": round(float(np.mean(precisions)) * 100, 2),
        "macro_recall": round(float(np.mean(recalls)) * 100, 2),
        "macro_f1": round(float(np.mean(f1s)) * 100, 2)
    }


def compute_confusion_matrix(y_true: np.ndarray, y_pred: np.ndarray, num_classes: int = 10) -> np.ndarray:
    cm = np.zeros((num_classes, num_classes), dtype=int)
    for t, p in zip(y_true, y_pred):
        cm[t, p] += 1
    return cm


def plot_confusion_matrix(cm: np.ndarray, classes: List[str], title: str, save_path: Path):
    plt.figure(figsize=(9, 8))
    plt.imshow(cm, interpolation="nearest", cmap=plt.cm.Blues)
    plt.title(title, fontsize=12, pad=12)
    plt.colorbar()

    tick_marks = np.arange(len(classes))
    plt.xticks(tick_marks, classes, rotation=45, ha="right", fontsize=9)
    plt.yticks(tick_marks, classes, fontsize=9)

    thresh = cm.max() / 2.0
    for i in range(cm.shape[0]):
        for j in range(cm.shape[1]):
            val = cm[i, j]
            plt.text(j, i, format(val, "d"),
                     horizontalalignment="center",
                     verticalalignment="center",
                     color="white" if val > thresh else "black",
                     fontsize=8)

    plt.ylabel("True Class", fontsize=10)
    plt.xlabel("Predicted Class", fontsize=10)
    plt.tight_layout()
    plt.savefig(save_path, dpi=200)
    plt.close()


def main():
    results_dir = PROJECT_ROOT / "results" / "nico_plus"
    models_dir = PROJECT_ROOT / "models" / "nico_plus"
    cm_dir = results_dir / "confusion_matrices"
    cm_dir.mkdir(parents=True, exist_ok=True)

    with open(results_dir / "test_split.json", "r", encoding="utf-8") as f:
        test_records = json.load(f)
    with open(results_dir / "class_mapping.json", "r", encoding="utf-8") as f:
        meta = json.load(f)

    classes = meta["benchmark_classes"]
    contexts = meta["contexts"]
    num_classes = len(classes)

    checkpoints = {
        "baseline": {
            "name": "Baseline ResNet-50 (ERM)",
            "path": models_dir / "baseline_resnet50.pth",
            "type": "resnet"
        },
        "corrected": {
            "name": "Corrected ResNet-50 (Group DRO)",
            "path": models_dir / "corrected_resnet50.pth",
            "type": "resnet"
        },
        "fusion": {
            "name": "ResNet50 + EfficientNet-B0 Fusion",
            "path": models_dir / "fusion_resnet50_effnetb0.pth",
            "type": "fusion"
        }
    }

    # Verify checkpoints exist
    for k, v in checkpoints.items():
        if not v["path"].exists():
            raise FileNotFoundError(f"Checkpoint not found: {v['path']}. Please run train_nico_models.py first.")

    # 1. Load or evaluate test split features
    cache_test = results_dir / "test_features.pt"
    if cache_test.exists():
        data = torch.load(cache_test, map_location="cpu", weights_only=False)
        r_te = data["resnet_feats"]
        e_te = data["effnet_feats"]
        y_true = data["labels"].numpy()
        c_true = data["contexts"].numpy()
        f_te = torch.cat([r_te, e_te], dim=1)
    else:
        raise FileNotFoundError(f"Test features cache {cache_test} not found.")

    is_seen = np.array([r["is_seen_context"] for r in test_records])

    # Evaluate each model
    results_bundle = {}
    category_rows = []
    context_rows = []
    all_cms = {}

    for m_key, m_info in checkpoints.items():
        print(f"\nEvaluating {m_info['name']}...")
        model = load_model_for_eval(m_info["type"], m_info["path"], num_classes)

        # Count parameters
        num_params = sum(p.numel() for p in model.parameters())
        num_trainable = sum(p.numel() for p in model.parameters() if p.requires_grad)
        ckpt_size_mb = round(m_info["path"].stat().st_size / (1024 * 1024), 2)

        # Benchmark inference time on a batch
        t0 = time.time()
        with torch.no_grad():
            if m_info["type"] == "fusion":
                logits = model.classifier(f_te)
            else:
                logits = model.model.fc(r_te)

        total_eval_time = time.time() - t0
        latency_ms_per_image = round((total_eval_time / len(test_records)) * 1000, 2)
        throughput = round(len(test_records) / max(total_eval_time, 1e-4), 1)

        probs = torch.softmax(logits, dim=1).numpy()
        y_pred = np.argmax(probs, axis=1)

        # Core Metrics
        overall = compute_metrics(y_true, y_pred, num_classes)
        seen_metrics = compute_metrics(y_true[is_seen], y_pred[is_seen], num_classes)
        unseen_metrics = compute_metrics(y_true[~is_seen], y_pred[~is_seen], num_classes)

        # Per-Category Accuracy
        cat_accs = {}
        for c_idx, c_name in enumerate(classes):
            mask = (y_true == c_idx)
            acc = round(float((y_pred[mask] == y_true[mask]).mean()) * 100, 2)
            cat_accs[c_name] = acc
            category_rows.append({
                "model": m_key,
                "model_name": m_info["name"],
                "category": c_name,
                "class_id": c_idx,
                "total_samples": int(mask.sum()),
                "accuracy": acc
            })

        # Per-Context Accuracy
        ctx_accs = {}
        for ctx_idx, ctx_name in enumerate(contexts):
            mask = (c_true == ctx_idx)
            acc = round(float((y_pred[mask] == y_true[mask]).mean()) * 100, 2)
            ctx_accs[ctx_name] = acc
            context_rows.append({
                "model": m_key,
                "model_name": m_info["name"],
                "context": ctx_name,
                "context_id": ctx_idx,
                "is_seen": ctx_name != "water",
                "total_samples": int(mask.sum()),
                "accuracy": acc
            })

        worst_ctx_name = min(ctx_accs.keys(), key=lambda k: ctx_accs[k])
        worst_ctx_acc = ctx_accs[worst_ctx_name]

        # Confusion Matrix
        cm = compute_confusion_matrix(y_true, y_pred, num_classes)
        all_cms[m_key] = cm.tolist()
        cm_plot_path = cm_dir / f"confusion_{m_key}.png"
        plot_confusion_matrix(cm, classes, f"{m_info['name']} - Confusion Matrix", cm_plot_path)

        results_bundle[m_key] = {
            "model_name": m_info["name"],
            "model_type": m_info["type"],
            "checkpoint": str(m_info["path"].relative_to(PROJECT_ROOT)).replace("\\", "/"),
            "checkpoint_size_mb": ckpt_size_mb,
            "total_parameters": num_params,
            "trainable_parameters": num_trainable,
            "inference_benchmarks": {
                "total_eval_time_sec": round(total_eval_time, 3),
                "latency_ms_per_image": latency_ms_per_image,
                "throughput_imgs_per_sec": throughput
            },
            "overall_accuracy": overall["accuracy"],
            "macro_precision": overall["macro_precision"],
            "macro_recall": overall["macro_recall"],
            "macro_f1": overall["macro_f1"],
            "seen_contexts_accuracy": seen_metrics["accuracy"],
            "unseen_context_accuracy": unseen_metrics["accuracy"],
            "worst_context_accuracy": worst_ctx_acc,
            "worst_context_name": worst_ctx_name,
            "category_accuracy": cat_accs,
            "context_accuracy": ctx_accs,
            "confusion_matrix_plot": str(cm_plot_path.relative_to(PROJECT_ROOT)).replace("\\", "/")
        }

        print(f"  Overall Acc: {overall['accuracy']}% | Seen Ctx Acc: {seen_metrics['accuracy']}% | Unseen (Water) Acc: {unseen_metrics['accuracy']}% | Worst Ctx: {worst_ctx_name} ({worst_ctx_acc}%)")

    # Save test_metrics.json
    output_metrics = {
        "dataset": "NICO++ Domain Generalization Benchmark",
        "benchmark_task": "10-Class Multi-Context Evaluation",
        "total_test_samples": len(test_records),
        "seen_test_samples": int(is_seen.sum()),
        "unseen_test_samples": int((~is_seen).sum()),
        "classes": classes,
        "contexts": contexts,
        "seen_contexts": meta["seen_contexts"],
        "unseen_context": meta["unseen_context"],
        "models": results_bundle,
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S")
    }

    test_metrics_file = results_dir / "test_metrics.json"
    with open(test_metrics_file, "w", encoding="utf-8") as f:
        json.dump(output_metrics, f, indent=2)
    print(f"\nSaved test metrics to {test_metrics_file}")

    # Save category_metrics.csv
    import csv
    with open(results_dir / "category_metrics.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["model", "model_name", "category", "class_id", "total_samples", "accuracy"])
        writer.writeheader()
        writer.writerows(category_rows)
    print(f"Saved category metrics to {results_dir / 'category_metrics.csv'}")

    # Save context_metrics.csv
    with open(results_dir / "context_metrics.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["model", "model_name", "context", "context_id", "is_seen", "total_samples", "accuracy"])
        writer.writeheader()
        writer.writerows(context_rows)
    print(f"Saved context metrics to {results_dir / 'context_metrics.csv'}")

    # Save confusion_matrices.json
    with open(cm_dir / "confusion_matrices.json", "w", encoding="utf-8") as f:
        json.dump({"classes": classes, "matrices": all_cms}, f, indent=2)
    print(f"Saved confusion matrices to {cm_dir / 'confusion_matrices.json'}")


if __name__ == "__main__":
    main()
