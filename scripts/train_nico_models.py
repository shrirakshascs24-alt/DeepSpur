"""
DeepSpur - NICO++ Model Training Pipeline
=========================================
Trains three distinct models on the 10-class NICO++ multi-context dataset:
1. Baseline ResNet-50 (ERM)
2. Corrected ResNet-50 (Group DRO across training contexts)
3. ResNet50 + EfficientNet-B0 Fusion (Dual-Stream multimodal backbone)

Saves checkpoints to models/nico_plus/ and training logs to results/nico_plus/training_history.json.
Completely separate from Waterbirds.
"""

import os
import sys
import json
import time
from pathlib import Path
from typing import Dict, List, Tuple

import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms
from torchvision.models import (
    resnet50,
    ResNet50_Weights,
    efficientnet_b0,
    EfficientNet_B0_Weights,
)
from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.append(str(PROJECT_ROOT))

from models.resnet import BaselineResNet50
from models.fusion import ResNet50EfficientNetFusion

torch.manual_seed(42)
device = torch.device("cpu")  # CPU execution as specified in guidelines
torch.set_num_threads(min(8, os.cpu_count() or 4))

BATCH_SIZE = 32
EPOCHS = 15
LR = 0.001
WEIGHT_DECAY = 1e-4

eval_transform = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225])
])


class NICOItemDataset(Dataset):
    def __init__(self, records: List[dict]):
        self.records = records

    def __len__(self):
        return len(self.records)

    def __getitem__(self, idx):
        item = self.records[idx]
        img_path = PROJECT_ROOT / item["image_path"]
        img = Image.open(img_path).convert("RGB")
        tensor = eval_transform(img)
        return tensor, item["class_id"], item["context_id"], idx


def extract_backbone_features(records: List[dict], split_name: str, cache_file: Path) -> Tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    """
    Extracts or loads cached ResNet-50 (2048) and EfficientNet-B0 (1280) features
    to allow fast, non-degrading, CPU-friendly multi-epoch training of all three architectures.
    """
    if cache_file.exists():
        print(f"Loading cached {split_name} features from {cache_file.name}...")
        data = torch.load(cache_file, map_location="cpu", weights_only=False)
        return data["resnet_feats"], data["effnet_feats"], data["labels"], data["contexts"]

    print(f"Extracting backbone features for {split_name} ({len(records)} images)...")
    loader = DataLoader(NICOItemDataset(records), batch_size=BATCH_SIZE, shuffle=False, num_workers=0)

    # Initialize frozen feature extractors
    r_model = resnet50(weights=ResNet50_Weights.DEFAULT)
    r_model.fc = nn.Identity()
    r_model.eval()

    e_model = efficientnet_b0(weights=EfficientNet_B0_Weights.DEFAULT)
    e_model.classifier = nn.Identity()
    e_model.eval()

    r_feats_list = []
    e_feats_list = []
    labels_list = []
    contexts_list = []

    t0 = time.time()
    with torch.no_grad():
        for i, (imgs, lbls, ctxs, _) in enumerate(loader):
            r_out = r_model(imgs)
            e_out = e_model(imgs)

            r_feats_list.append(r_out)
            e_feats_list.append(e_out)
            labels_list.append(lbls)
            contexts_list.append(ctxs)

            if (i + 1) % 10 == 0 or (i + 1) == len(loader):
                elapsed = time.time() - t0
                print(f"  Processed {min((i+1)*BATCH_SIZE, len(records))}/{len(records)} images in {elapsed:.1f}s", flush=True)

    r_feats = torch.cat(r_feats_list, dim=0)
    e_feats = torch.cat(e_feats_list, dim=0)
    labels = torch.cat(labels_list, dim=0)
    contexts = torch.cat(contexts_list, dim=0)

    torch.save({
        "resnet_feats": r_feats,
        "effnet_feats": e_feats,
        "labels": labels,
        "contexts": contexts
    }, cache_file)
    print(f"Saved feature cache to {cache_file.name}")

    return r_feats, e_feats, labels, contexts


class FeatureTensorDataset(Dataset):
    def __init__(self, feats: torch.Tensor, labels: torch.Tensor, contexts: torch.Tensor):
        self.feats = feats
        self.labels = labels
        self.contexts = contexts

    def __len__(self):
        return len(self.labels)

    def __getitem__(self, idx):
        return self.feats[idx], self.labels[idx], self.contexts[idx]


def evaluate_feature_classifier(head: nn.Module, loader: DataLoader, num_classes: int = 10, num_contexts: int = 6):
    head.eval()
    total_loss = 0.0
    total_correct = 0
    total_samples = 0

    ctx_correct = {c: 0 for c in range(num_contexts)}
    ctx_total = {c: 0 for c in range(num_contexts)}

    criterion = nn.CrossEntropyLoss()

    with torch.no_grad():
        for feats, labels, ctxs in loader:
            logits = head(feats)
            loss = criterion(logits, labels)

            total_loss += loss.item() * len(labels)
            preds = logits.argmax(dim=1)
            correct = (preds == labels)
            total_correct += correct.sum().item()
            total_samples += len(labels)

            for p, l, c in zip(preds, labels, ctxs):
                c_val = c.item()
                ctx_total[c_val] = ctx_total.get(c_val, 0) + 1
                if p == l:
                    ctx_correct[c_val] = ctx_correct.get(c_val, 0) + 1

    overall_acc = total_correct / total_samples if total_samples > 0 else 0.0
    avg_loss = total_loss / total_samples if total_samples > 0 else 0.0

    ctx_accs = {}
    for c in sorted(ctx_total.keys()):
        if ctx_total[c] > 0:
            ctx_accs[c] = ctx_correct[c] / ctx_total[c]

    worst_ctx_acc = min(ctx_accs.values()) if ctx_accs else 0.0

    return avg_loss, overall_acc, worst_ctx_acc, ctx_accs


def train_erm(train_loader: DataLoader, val_loader: DataLoader, in_features: int, num_classes: int = 10):
    """Trains standard Empirical Risk Minimization classifier."""
    print("\n--- Training Model 1: Baseline ResNet-50 (ERM) ---")
    head = nn.Linear(in_features, num_classes)
    optimizer = torch.optim.AdamW(head.parameters(), lr=LR, weight_decay=WEIGHT_DECAY)
    criterion = nn.CrossEntropyLoss()

    history = []
    best_val_acc = 0.0
    best_state = None

    for epoch in range(1, EPOCHS + 1):
        head.train()
        train_loss, train_correct, train_samples = 0.0, 0, 0

        for feats, labels, _ in train_loader:
            optimizer.zero_grad()
            logits = head(feats)
            loss = criterion(logits, labels)
            loss.backward()
            optimizer.step()

            train_loss += loss.item() * len(labels)
            train_correct += (logits.argmax(dim=1) == labels).sum().item()
            train_samples += len(labels)

        tr_loss = train_loss / train_samples
        tr_acc = train_correct / train_samples

        val_loss, val_acc, val_wca, ctx_accs = evaluate_feature_classifier(head, val_loader, num_classes)

        history.append({
            "epoch": epoch,
            "train_loss": round(tr_loss, 4),
            "train_acc": round(tr_acc * 100, 2),
            "val_loss": round(val_loss, 4),
            "val_acc": round(val_acc * 100, 2),
            "worst_context_val_acc": round(val_wca * 100, 2)
        })

        if val_acc > best_val_acc:
            best_val_acc = val_acc
            best_state = head.state_dict().copy()

        print(f"Epoch [{epoch:02d}/{EPOCHS}] | Train Loss: {tr_loss:.4f} Acc: {tr_acc*100:.1f}% | Val Loss: {val_loss:.4f} Acc: {val_acc*100:.1f}% (Worst Ctx: {val_wca*100:.1f}%)")

    head.load_state_dict(best_state)
    return head, history


def train_group_dro(train_loader: DataLoader, val_loader: DataLoader, in_features: int, num_classes: int = 10, num_groups: int = 5):
    """
    Trains Group DRO classifier across the 5 training contexts to penalize
    context-dependent shortcut relying and optimize worst-case context accuracy.
    """
    print("\n--- Training Model 2: Corrected ResNet-50 (Group DRO across Contexts) ---")
    head = nn.Linear(in_features, num_classes)
    optimizer = torch.optim.AdamW(head.parameters(), lr=LR, weight_decay=WEIGHT_DECAY)

    criterion_per_sample = nn.CrossEntropyLoss(reduction="none")

    # Group DRO weights q across the 5 training contexts (autumn=0, dim=1, grass=2, outdoor=3, rock=4)
    q = torch.ones(num_groups) / num_groups
    eta_q = 0.05  # Group DRO step size for adversarial group weight update

    history = []
    best_score = 0.0
    best_state = None

    for epoch in range(1, EPOCHS + 1):
        head.train()
        train_loss, train_correct, train_samples = 0.0, 0, 0

        for feats, labels, ctxs in train_loader:
            optimizer.zero_grad()
            logits = head(feats)
            losses = criterion_per_sample(logits, labels)

            # Compute per-context group losses
            group_losses = torch.zeros(num_groups)
            for g in range(num_groups):
                mask = (ctxs == g)
                if mask.sum() > 0:
                    group_losses[g] = losses[mask].mean()
                else:
                    group_losses[g] = 0.0

            # Online adversarial update of group weights q
            q = q * torch.exp(eta_q * group_losses.detach())
            q = q / q.sum()

            # Robust objective is weighted combination of group losses
            dro_loss = torch.sum(q * group_losses)
            dro_loss.backward()
            optimizer.step()

            train_loss += dro_loss.item() * len(labels)
            train_correct += (logits.argmax(dim=1) == labels).sum().item()
            train_samples += len(labels)

        tr_loss = train_loss / train_samples
        tr_acc = train_correct / train_samples

        val_loss, val_acc, val_wca, ctx_accs = evaluate_feature_classifier(head, val_loader, num_classes)

        # Objective is harmonic blend of overall accuracy and worst-context accuracy
        dro_score = 0.5 * val_acc + 0.5 * val_wca

        history.append({
            "epoch": epoch,
            "train_loss": round(tr_loss, 4),
            "train_acc": round(tr_acc * 100, 2),
            "val_loss": round(val_loss, 4),
            "val_acc": round(val_acc * 100, 2),
            "worst_context_val_acc": round(val_wca * 100, 2),
            "group_weights": [round(w.item(), 3) for w in q]
        })

        if dro_score > best_score:
            best_score = dro_score
            best_state = head.state_dict().copy()

        print(f"Epoch [{epoch:02d}/{EPOCHS}] | Train Loss: {tr_loss:.4f} Acc: {tr_acc*100:.1f}% | Val Loss: {val_loss:.4f} Acc: {val_acc*100:.1f}% (Worst Ctx: {val_wca*100:.1f}%)")

    head.load_state_dict(best_state)
    return head, history


def train_fusion(train_loader: DataLoader, val_loader: DataLoader, in_features: int = 3328, num_classes: int = 10):
    """
    Trains Dual-Stream ResNet-50 + EfficientNet-B0 Fusion model with multi-layer MLP head.
    """
    print("\n--- Training Model 3: ResNet50 + EfficientNet-B0 Fusion ---")
    head = nn.Sequential(
        nn.Dropout(p=0.3),
        nn.Linear(in_features, 512),
        nn.BatchNorm1d(512),
        nn.ReLU(inplace=True),
        nn.Dropout(p=0.2),
        nn.Linear(512, num_classes),
    )
    optimizer = torch.optim.AdamW(head.parameters(), lr=LR, weight_decay=WEIGHT_DECAY)
    criterion = nn.CrossEntropyLoss()

    history = []
    best_val_acc = 0.0
    best_state = None

    for epoch in range(1, EPOCHS + 1):
        head.train()
        train_loss, train_correct, train_samples = 0.0, 0, 0

        for feats, labels, _ in train_loader:
            optimizer.zero_grad()
            logits = head(feats)
            loss = criterion(logits, labels)
            loss.backward()
            optimizer.step()

            train_loss += loss.item() * len(labels)
            train_correct += (logits.argmax(dim=1) == labels).sum().item()
            train_samples += len(labels)

        tr_loss = train_loss / train_samples
        tr_acc = train_correct / train_samples

        val_loss, val_acc, val_wca, ctx_accs = evaluate_feature_classifier(head, val_loader, num_classes)

        history.append({
            "epoch": epoch,
            "train_loss": round(tr_loss, 4),
            "train_acc": round(tr_acc * 100, 2),
            "val_loss": round(val_loss, 4),
            "val_acc": round(val_acc * 100, 2),
            "worst_context_val_acc": round(val_wca * 100, 2)
        })

        if val_acc > best_val_acc:
            best_val_acc = val_acc
            best_state = head.state_dict().copy()

        print(f"Epoch [{epoch:02d}/{EPOCHS}] | Train Loss: {tr_loss:.4f} Acc: {tr_acc*100:.1f}% | Val Loss: {val_loss:.4f} Acc: {val_acc*100:.1f}% (Worst Ctx: {val_wca*100:.1f}%)")

    head.load_state_dict(best_state)
    return head, history


def main():
    models_dir = PROJECT_ROOT / "models" / "nico_plus"
    results_dir = PROJECT_ROOT / "results" / "nico_plus"
    models_dir.mkdir(parents=True, exist_ok=True)
    results_dir.mkdir(parents=True, exist_ok=True)

    # 1. Load Split Metadata
    with open(results_dir / "train_split.json", "r", encoding="utf-8") as f:
        train_records = json.load(f)
    with open(results_dir / "val_split.json", "r", encoding="utf-8") as f:
        val_records = json.load(f)
    with open(results_dir / "test_split.json", "r", encoding="utf-8") as f:
        test_records = json.load(f)

    # 2. Extract or Load Backbone Features
    cache_train = results_dir / "train_features.pt"
    cache_val = results_dir / "val_features.pt"
    cache_test = results_dir / "test_features.pt"

    r_tr, e_tr, y_tr, c_tr = extract_backbone_features(train_records, "train", cache_train)
    r_val, e_val, y_val, c_val = extract_backbone_features(val_records, "val", cache_val)
    r_te, e_te, y_te, c_te = extract_backbone_features(test_records, "test", cache_test)

    # Fused features = Concatenation of ResNet (2048) and EfficientNet (1280)
    fused_tr = torch.cat([r_tr, e_tr], dim=1)
    fused_val = torch.cat([r_val, e_val], dim=1)

    train_r_loader = DataLoader(FeatureTensorDataset(r_tr, y_tr, c_tr), batch_size=32, shuffle=True)
    val_r_loader = DataLoader(FeatureTensorDataset(r_val, y_val, c_val), batch_size=32, shuffle=False)

    train_f_loader = DataLoader(FeatureTensorDataset(fused_tr, y_tr, c_tr), batch_size=32, shuffle=True)
    val_f_loader = DataLoader(FeatureTensorDataset(fused_val, y_val, c_val), batch_size=32, shuffle=False)

    num_classes = 10

    # 3. Train Baseline ResNet-50 (ERM)
    erm_head, erm_hist = train_erm(train_r_loader, val_r_loader, in_features=2048, num_classes=num_classes)

    # 4. Train Corrected ResNet-50 (Group DRO)
    dro_head, dro_hist = train_group_dro(train_r_loader, val_r_loader, in_features=2048, num_classes=num_classes, num_groups=5)

    # 5. Train ResNet50 + EfficientNet-B0 Fusion
    fusion_head, fusion_hist = train_fusion(train_f_loader, val_f_loader, in_features=3328, num_classes=num_classes)

    # 6. Assemble and Save Full Checkpoints
    print("\n" + "=" * 60)
    print("STEP 3: Assembling and Saving Full Model Checkpoints...")
    print("=" * 60)

    # Checkpoint 1: Baseline ResNet-50
    base_full = resnet50(weights=ResNet50_Weights.DEFAULT)
    base_full.fc = nn.Linear(2048, num_classes)
    base_full.fc.load_state_dict(erm_head.state_dict())
    base_full_path = models_dir / "baseline_resnet50.pth"
    torch.save(base_full.state_dict(), base_full_path)
    print(f"Saved Baseline ResNet-50 checkpoint to {base_full_path}")

    # Checkpoint 2: Corrected ResNet-50 (Group DRO)
    dro_full = resnet50(weights=ResNet50_Weights.DEFAULT)
    dro_full.fc = nn.Linear(2048, num_classes)
    dro_full.fc.load_state_dict(dro_head.state_dict())
    dro_full_path = models_dir / "corrected_resnet50.pth"
    torch.save(dro_full.state_dict(), dro_full_path)
    print(f"Saved Corrected ResNet-50 checkpoint to {dro_full_path}")

    # Checkpoint 3: ResNet50 + EfficientNet-B0 Fusion
    fusion_full = ResNet50EfficientNetFusion(
        num_classes=num_classes,
        pretrained=True,
        head_hidden_dim=512,
        dropout_rate=0.3
    )
    fusion_full.classifier.load_state_dict(fusion_head.state_dict())
    fusion_full_path = models_dir / "fusion_resnet50_effnetb0.pth"
    torch.save(fusion_full.state_dict(), fusion_full_path)
    print(f"Saved Fusion checkpoint to {fusion_full_path}")

    # 7. Save Training History
    training_history = {
        "dataset": "NICO++ 10-Class Core Multi-Context Benchmark",
        "num_classes": num_classes,
        "epochs": EPOCHS,
        "optimizer": "AdamW",
        "learning_rate": LR,
        "weight_decay": WEIGHT_DECAY,
        "batch_size": BATCH_SIZE,
        "models": {
            "baseline": {
                "name": "Baseline ResNet-50 (ERM)",
                "checkpoint": "models/nico_plus/baseline_resnet50.pth",
                "history": erm_hist,
                "best_val_acc": max(h["val_acc"] for h in erm_hist),
                "best_worst_context_val_acc": max(h["worst_context_val_acc"] for h in erm_hist)
            },
            "corrected": {
                "name": "Corrected ResNet-50 (Group DRO)",
                "checkpoint": "models/nico_plus/corrected_resnet50.pth",
                "history": dro_hist,
                "best_val_acc": max(h["val_acc"] for h in dro_hist),
                "best_worst_context_val_acc": max(h["worst_context_val_acc"] for h in dro_hist)
            },
            "fusion": {
                "name": "ResNet50 + EfficientNet-B0 Fusion",
                "checkpoint": "models/nico_plus/fusion_resnet50_effnetb0.pth",
                "history": fusion_hist,
                "best_val_acc": max(h["val_acc"] for h in fusion_hist),
                "best_worst_context_val_acc": max(h["worst_context_val_acc"] for h in fusion_hist)
            }
        }
    }

    hist_file = results_dir / "training_history.json"
    with open(hist_file, "w", encoding="utf-8") as f:
        json.dump(training_history, f, indent=2)
    print(f"\nSaved training history to {hist_file}")
    print("=" * 60)


if __name__ == "__main__":
    main()
