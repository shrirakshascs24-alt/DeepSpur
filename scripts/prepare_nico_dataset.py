"""
DeepSpur - NICO++ Dataset Preparation & Split Generator
======================================================
Inspects official NICO_DG annotations, catalogues all 60 categories across 6 contexts,
generates comprehensive dataset statistics, and constructs reproducible, balanced, leak-free
train, val, seen-test, and unseen-context-test splits for the 10-class core benchmark.
"""

import os
import sys
import json
import random
import glob
from pathlib import Path
from collections import defaultdict

# Fixed random seed for complete reproducibility
RANDOM_SEED = 42
random.seed(RANDOM_SEED)

PROJECT_ROOT = Path(__file__).resolve().parent.parent

# 10 Core Benchmark Categories spanning Animals and Vehicles with rich contextual variance
BENCHMARK_CLASSES = [
    "airplane",
    "bear",
    "bicycle",
    "bird",
    "car",
    "cat",
    "dog",
    "frog",
    "lion",
    "ship"
]
CLASS_TO_IDX = {name: idx for idx, name in enumerate(BENCHMARK_CLASSES)}

CONTEXTS = ["autumn", "dim", "grass", "outdoor", "rock", "water"]
CONTEXT_TO_IDX = {ctx: idx for idx, ctx in enumerate(CONTEXTS)}

SEEN_CONTEXTS = ["autumn", "dim", "grass", "outdoor", "rock"]
UNSEEN_CONTEXT = "water"


def main():
    official_dir = PROJECT_ROOT / "data" / "NICO_DG_official"
    images_dir = PROJECT_ROOT / "data" / "NICO_DG"
    alt_images_dir = PROJECT_ROOT / "data" / "NICO++"
    output_dir = PROJECT_ROOT / "results" / "nico_plus"
    output_dir.mkdir(parents=True, exist_ok=True)

    print("=" * 60)
    print("STEP 1: Scanning official NICO_DG annotation files...")
    print("=" * 60)

    txt_files = sorted(glob.glob(str(official_dir / "*.txt")))
    if not txt_files:
        raise FileNotFoundError(f"No annotation files found in {official_dir}")

    all_official_classes = {}
    context_counts = defaultdict(int)
    category_counts = defaultdict(int)
    matrix_ctx_cat = defaultdict(lambda: defaultdict(int))
    split_file_counts = {}

    official_train_samples = defaultdict(lambda: defaultdict(list)) # [ctx][cat] -> list of relative image paths
    official_test_samples = defaultdict(lambda: defaultdict(list))

    for txt_path in txt_files:
        file_name = Path(txt_path).name
        split_type = "train" if "_train" in file_name else "test"
        ctx_name = file_name.replace("_train.txt", "").replace("_test.txt", "")

        with open(txt_path, "r", encoding="utf-8") as f:
            lines = [line.strip() for line in f if line.strip()]

        split_file_counts[file_name] = len(lines)

        for line in lines:
            parts = line.rsplit(" ", 1)
            if len(parts) != 2:
                continue
            rel_path, raw_cls_id = parts[0], int(parts[1])
            # rel_path is like: NICO_DG/autumn/giraffe/autumn_0000002.jpg
            subparts = rel_path.replace("\\", "/").split("/")
            if len(subparts) >= 4:
                ctx = subparts[1]
                cat = subparts[2]
                all_official_classes[raw_cls_id] = cat
                context_counts[ctx] += 1
                category_counts[cat] += 1
                matrix_ctx_cat[ctx][cat] += 1

                # Normalize image path relative to data/
                norm_path = f"data/{rel_path}"
                if split_type == "train":
                    official_train_samples[ctx][cat].append(norm_path)
                else:
                    official_test_samples[ctx][cat].append(norm_path)

    total_official_images = sum(context_counts.values())
    print(f"Total official images parsed: {total_official_images}")
    print(f"Total official classes: {len(all_official_classes)}")
    print(f"Total official contexts: {len(context_counts)}")

    # -------------------------------------------------------------
    # 2. Build Dataset Statistics Report
    # -------------------------------------------------------------
    sorted_classes = [all_official_classes[cid] for cid in sorted(all_official_classes.keys())]
    
    stats = {
        "dataset_name": "NICO++ (Non-I.I.D. Image Dataset with Contexts)",
        "protocol": "Domain Generalization (DG) Benchmark Protocol",
        "total_images": total_official_images,
        "num_classes": len(sorted_classes),
        "num_contexts": len(CONTEXTS),
        "contexts": CONTEXTS,
        "context_distribution": dict(context_counts),
        "official_split_file_counts": split_file_counts,
        "all_classes": sorted_classes,
        "benchmark_task": {
            "name": "NICO++ 10-Class Core Multi-Context Robustness Benchmark",
            "classes": BENCHMARK_CLASSES,
            "class_to_idx": CLASS_TO_IDX,
            "seen_contexts": SEEN_CONTEXTS,
            "unseen_context": UNSEEN_CONTEXT,
            "description": "Evaluates domain generalization and spurious background reliance across 5 seen contexts (autumn, dim, grass, outdoor, rock) and 1 held-out out-of-distribution context (water)."
        }
    }

    stats_file = output_dir / "dataset_statistics.json"
    with open(stats_file, "w", encoding="utf-8") as f:
        json.dump(stats, f, indent=2)
    print(f"Saved dataset statistics to {stats_file}")

    # Save class mappings
    class_mapping_data = {
        "benchmark_classes": BENCHMARK_CLASSES,
        "class_to_idx": CLASS_TO_IDX,
        "idx_to_class": {idx: name for name, idx in CLASS_TO_IDX.items()},
        "contexts": CONTEXTS,
        "context_to_idx": CONTEXT_TO_IDX,
        "seen_contexts": SEEN_CONTEXTS,
        "unseen_context": UNSEEN_CONTEXT,
    }
    with open(output_dir / "class_mapping.json", "w", encoding="utf-8") as f:
        json.dump(class_mapping_data, f, indent=2)

    # -------------------------------------------------------------
    # 3. Create Reproducible Benchmark Splits for the 10 Core Classes
    # -------------------------------------------------------------
    print("\n" + "=" * 60)
    print("STEP 2: Creating reproducible, leak-free benchmark splits...")
    print("=" * 60)

    train_records = []
    val_records = []
    test_seen_records = []
    test_unseen_records = []

    # Target counts per (class, context) cell to ensure balanced representation:
    # Train: 30 images per (class, seen_ctx) -> 30 * 10 * 5 = 1500 images
    # Val: 10 images per (class, seen_ctx) -> 10 * 10 * 5 = 500 images
    # Seen Test: 20 images per (class, seen_ctx) -> 20 * 10 * 5 = 1000 images
    # Unseen Test: 50 images per class in 'water' context -> 50 * 10 = 500 images
    # Total evaluation test set: 1,500 images

    TRAIN_PER_CELL = 30
    VAL_PER_CELL = 10
    TEST_SEEN_PER_CELL = 20
    TEST_UNSEEN_PER_CELL = 50

    all_used_paths = set()

    # Seen contexts
    for cat in BENCHMARK_CLASSES:
        cls_id = CLASS_TO_IDX[cat]
        for ctx in SEEN_CONTEXTS:
            ctx_id = CONTEXT_TO_IDX[ctx]

            # Collect official train pool
            train_pool = [p for p in official_train_samples[ctx][cat] if (PROJECT_ROOT / p).exists()]
            random.shuffle(train_pool)

            train_selected = train_pool[:TRAIN_PER_CELL]
            val_selected = train_pool[TRAIN_PER_CELL : TRAIN_PER_CELL + VAL_PER_CELL]

            for p in train_selected:
                assert p not in all_used_paths, f"Leakage detected for {p}"
                all_used_paths.add(p)
                train_records.append({
                    "image_path": p,
                    "filename": Path(p).name,
                    "category": cat,
                    "class_id": cls_id,
                    "context": ctx,
                    "context_id": ctx_id,
                    "is_seen_context": True,
                    "split": "train"
                })

            for p in val_selected:
                assert p not in all_used_paths, f"Leakage detected for {p}"
                all_used_paths.add(p)
                val_records.append({
                    "image_path": p,
                    "filename": Path(p).name,
                    "category": cat,
                    "class_id": cls_id,
                    "context": ctx,
                    "context_id": ctx_id,
                    "is_seen_context": True,
                    "split": "val"
                })

            # Collect official test pool
            test_pool = [p for p in official_test_samples[ctx][cat] if (PROJECT_ROOT / p).exists()]
            random.shuffle(test_pool)
            test_selected = test_pool[:TEST_SEEN_PER_CELL]

            for p in test_selected:
                assert p not in all_used_paths, f"Leakage detected for {p}"
                all_used_paths.add(p)
                test_seen_records.append({
                    "image_path": p,
                    "filename": Path(p).name,
                    "category": cat,
                    "class_id": cls_id,
                    "context": ctx,
                    "context_id": ctx_id,
                    "is_seen_context": True,
                    "split": "test"
                })

    # Unseen context ('water')
    for cat in BENCHMARK_CLASSES:
        cls_id = CLASS_TO_IDX[cat]
        ctx = UNSEEN_CONTEXT
        ctx_id = CONTEXT_TO_IDX[ctx]

        # Use samples from official test split of water
        unseen_pool = [p for p in official_test_samples[ctx][cat] if (PROJECT_ROOT / p).exists()]
        if len(unseen_pool) < TEST_UNSEEN_PER_CELL:
            # augment from train pool of water if needed, since water is completely held out anyway
            extra = [p for p in official_train_samples[ctx][cat] if (PROJECT_ROOT / p).exists()]
            unseen_pool.extend(extra)

        random.shuffle(unseen_pool)
        unseen_selected = unseen_pool[:TEST_UNSEEN_PER_CELL]

        for p in unseen_selected:
            assert p not in all_used_paths, f"Leakage detected for {p}"
            all_used_paths.add(p)
            test_unseen_records.append({
                "image_path": p,
                "filename": Path(p).name,
                "category": cat,
                "class_id": cls_id,
                "context": ctx,
                "context_id": ctx_id,
                "is_seen_context": False,
                "split": "test"
            })

    test_all_records = test_seen_records + test_unseen_records

    print(f"Train split size: {len(train_records)}")
    print(f"Val split size:   {len(val_records)}")
    print(f"Seen test size:   {len(test_seen_records)}")
    print(f"Unseen test size: {len(test_unseen_records)}")
    print(f"Total test size:  {len(test_all_records)}")
    print(f"Total unique images used: {len(all_used_paths)} (Zero leakage verified)")

    # Save split JSON files
    with open(output_dir / "train_split.json", "w", encoding="utf-8") as f:
        json.dump(train_records, f, indent=2)
    with open(output_dir / "val_split.json", "w", encoding="utf-8") as f:
        json.dump(val_records, f, indent=2)
    with open(output_dir / "test_split.json", "w", encoding="utf-8") as f:
        json.dump(test_all_records, f, indent=2)

    split_metadata = {
        "random_seed": RANDOM_SEED,
        "classes": BENCHMARK_CLASSES,
        "seen_contexts": SEEN_CONTEXTS,
        "unseen_context": UNSEEN_CONTEXT,
        "split_counts": {
            "train": len(train_records),
            "val": len(val_records),
            "test_seen": len(test_seen_records),
            "test_unseen": len(test_unseen_records),
            "test_total": len(test_all_records),
            "total_benchmark_samples": len(all_used_paths)
        },
        "per_class_train_count": len(train_records) // len(BENCHMARK_CLASSES),
        "per_class_val_count": len(val_records) // len(BENCHMARK_CLASSES),
        "per_class_test_seen_count": len(test_seen_records) // len(BENCHMARK_CLASSES),
        "per_class_test_unseen_count": len(test_unseen_records) // len(BENCHMARK_CLASSES),
    }

    with open(output_dir / "split_metadata.json", "w", encoding="utf-8") as f:
        json.dump(split_metadata, f, indent=2)

    print(f"\nSuccessfully generated and saved all splits in {output_dir}")
    print("=" * 60)


if __name__ == "__main__":
    main()
