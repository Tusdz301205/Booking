"""Build the GlowMe extension of VLSP 2018, including the Beauty Services domain."""
from __future__ import annotations

import collections
import csv
import hashlib
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import absa_format as F
import dataset_utils as G


ROOT = Path(__file__).resolve().parents[2]
WORKSPACE = ROOT.parents[3]  # GlowMe/; dataset now lives in api/ml/training_results/dataset.
ARCHIVE = ROOT / "ho_tro/original_reference/absa-vlsp-2018-main.zip"
OUTPUT = ROOT / "ho_tro/vlsp2018_mo_rong.jsonl"
OUTPUT_CSV = ROOT / "vlsp2018_mo_rong.csv"
DOMAIN_NAMES = {"hotel": "khach_san", "restaurant": "nha_hang", "beauty": "lam_dep"}
ADDITIONS = {
    "hotel": "nguon/vlsp2018_khach_san/1_khach_san_huan_luyen_bo_sung.csv",
    "restaurant": "nguon/vlsp2018_nha_hang/1_nha_hang_huan_luyen_bo_sung.csv",
}
BEAUTY_FILES = {
    "train": "nguon/vlsp2018_lam_dep/1_huan_luyen.csv",
    "dev": "nguon/vlsp2018_lam_dep/2_kiem_dinh.csv",
    "test": "nguon/vlsp2018_lam_dep/3_kiem_thu.csv",
}


def encoded_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def read_table(raw, domain):
    header, records, problems, _ = F.parse_csv(raw, F.TAXONOMIES[domain])
    if problems or header != ["Review", *F.TAXONOMIES[domain]]:
        raise ValueError(f"Invalid {domain} source: {problems[:3]}")
    return records


def add_records(rows, records, domain, source, split, source_file, provenance):
    synthetic = source != "vlsp2018"
    for position, record in enumerate(records, start=1):
        labels = dict(zip(F.TAXONOMIES[domain], record.vector(F.TAXONOMIES[domain])))
        row = {
            "id": f"{source}.{domain}.{split}.{position}",
            "linh_vuc": DOMAIN_NAMES[domain],
            "nguon": source,
            "tap": split,
            "tep_nguon": source_file,
            "ban_ghi_nguon": position,
            "du_lieu_tong_hop": synthetic,
            "Review": record.text,
            "nhan": labels,
        }
        if synthetic:
            original = provenance[(Path(source_file).with_suffix(".txt").name, position)]
            if original["text_sha1"] != G.short_hash(record.text, 40):
                raise ValueError(f"Provenance text mismatch: {row['id']}")
            row["nguon_tao"] = original
        rows.append(row)


def evaluation_index(rows):
    exact = collections.defaultdict(list)
    near = G.ShingleIndex(max_df=10**9)
    for row in rows:
        exact[G.norm_key(row["Review"])].append(row["id"])
        near.add(row["id"], G.shingles(row["Review"]))
    return exact, near


def find_match(row, exact, near):
    key = G.norm_key(row["Review"])
    if key in exact:
        return {"loai": "trung_van_ban", "doi_chieu": sorted(exact[key])[0]}
    matches = sorted(near.query(G.shingles(row["Review"])), key=lambda hit: (-hit[1], hit[0]))
    if matches:
        return {"loai": "gan_trung_van_ban", "doi_chieu": matches[0][0], "jaccard": matches[0][1]}
    return None


def build():
    manifest = json.loads((ROOT / "ho_tro/metadata/dataset_manifest.json").read_text("utf-8"))
    source_checksums = {}
    with (ROOT / "ho_tro/metadata/generation_provenance.csv").open(encoding="utf-8", newline="") as stream:
        provenance = {(r["file"], int(r["txt_id"])): r for r in csv.DictReader(stream)}
    with (ROOT / "ho_tro/metadata/vlsp_train_overlap_with_dev_test.csv").open(encoding="utf-8", newline="") as stream:
        known_overlap = {(r["domain"], int(r["official_train_id"])) for r in csv.DictReader(stream)}

    # The expanded files include the original train rows. Read only their additions here.
    rows = []
    official = G.VLSPSource(str(ARCHIVE))
    try:
        for domain in ("hotel", "restaurant"):
            for split in ("train", "dev", "test"):
                raw = official.read(domain, split, "csv")
                ref = "VLSP2018/" + official.member(domain, split, "csv")
                source_checksums[ref] = hashlib.sha256(raw).hexdigest()
                add_records(rows, read_table(raw, domain), domain, "vlsp2018", split, ref, provenance)
    finally:
        official._zip.close()

    for domain, ref in ADDITIONS.items():
        raw = (ROOT / ref).read_bytes()
        source_checksums[ref] = hashlib.sha256(raw).hexdigest()
        add_records(rows, read_table(raw, domain), domain, "vlsp2018_bo_sung", "train", ref, provenance)
    for split, ref in BEAUTY_FILES.items():
        raw = (ROOT / ref).read_bytes()
        source_checksums[ref] = hashlib.sha256(raw).hexdigest()
        add_records(rows, read_table(raw, "beauty"), "beauty", "beauty_services", split, ref, provenance)
    for item in manifest["datasets"]:
        ref = item["path_csv"]
        if ref in source_checksums and source_checksums[ref] != item["csv_sha256"]:
            raise ValueError(f"Source checksum changed: {ref}")
    if len(rows) != 14767 or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Source row counts or IDs are inconsistent")

    evaluation = [r for r in rows if r["tap"] != "train"]
    exact, near = evaluation_index(evaluation)
    kept, excluded = [], []
    for row in rows:
        reason = None
        if row["tap"] == "train":
            domain = next(k for k, v in DOMAIN_NAMES.items() if v == row["linh_vuc"])
            if row["nguon"] == "vlsp2018" and (domain, row["ban_ghi_nguon"]) in known_overlap:
                reason = {"loai": "danh_sach_trung_dev_test_da_kiem_tra"}
            elif row["nguon"] == "vlsp2018_bo_sung":
                parents = row["nguon_tao"]["parent_review_ids"].split(";")
                if any((domain, int(parent.split("#")[1])) in known_overlap for parent in parents if parent):
                    reason = {"loai": "tao_tu_mau_train_trung_dev_test"}
            if reason is None:
                reason = find_match(row, exact, near)
        if reason:
            excluded.append({"ban_ghi": row, "ly_do": reason})
        else:
            kept.append(row)

    dev_exact, dev_near = evaluation_index([r for r in evaluation if r["tap"] == "dev"])
    evaluation_overlap = []
    for row in evaluation:
        if row["tap"] == "test":
            match = find_match(row, dev_exact, dev_near)
            if match:
                evaluation_overlap.append({"id_test": row["id"], **match})

    content = "".join(encoded_json(r) + "\n" for r in kept).encode("utf-8")
    columns = ["id", "linh_vuc", "tap", "Review", "nhan"]
    table = io.StringIO(newline="")
    writer = csv.DictWriter(table, fieldnames=columns, lineterminator="\n")
    writer.writeheader()
    for row in kept:
        flat = {key: row[key] for key in columns}
        flat["nhan"] = encoded_json(row["nhan"])
        writer.writerow(flat)
    csv_content = table.getvalue().encode("utf-8-sig")
    counts = collections.Counter((r["linh_vuc"], r["tap"], r["nguon"]) for r in kept)
    report = {
        "ten": "VLSP 2018 mở rộng cho GlowMe",
        "pham_vi": "Bản mở rộng của dự án, sử dụng VLSP 2018 làm nền và bổ sung miền Beauty Services",
        "cac_mien": {
            "khach_san": {"ten": "Khách sạn", "co_du_lieu_vlsp_chinh_thuc": True},
            "nha_hang": {"ten": "Nhà hàng", "co_du_lieu_vlsp_chinh_thuc": True},
            "lam_dep": {"ten": "Beauty Services", "vai_tro": "Miền làm đẹp do nhóm bổ sung vào bản mở rộng", "du_lieu_tong_hop": True},
        },
        "tep_du_lieu": OUTPUT.relative_to(ROOT).as_posix(),
        "tep_csv": OUTPUT_CSV.name,
        "dinh_dang": "JSONL UTF-8, mỗi dòng là một đánh giá",
        "quyen_su_dung_vlsp2018": {
            "nguoi_dung_xac_nhan": "Tôi đã được toàn quyền với bộ dữ liệu VLSP 2018",
            "ngay_xac_nhan": "2026-11-04",
        },
        "so_ban_ghi_truoc_loc": len(rows),
        "so_ban_ghi": len(kept),
        "sha256": hashlib.sha256(content).hexdigest(),
        "csv_sha256": hashlib.sha256(csv_content).hexdigest(),
        "cot_csv": columns,
        "nhan_csv": "Đối tượng JSON chứa tên khía cạnh và mã cảm xúc, đọc bằng json.loads. Các mã 0/1/2/3 được giữ theo nguồn.",
        "so_luong_theo_tap": dict(collections.Counter(r["tap"] for r in kept)),
        "chi_tiet": [{"linh_vuc": domain, "tap": split, "nguon": source, "so_luong": n}
                     for (domain, split, source), n in sorted(counts.items())],
        "khia_canh": {DOMAIN_NAMES[k]: v for k, v in F.TAXONOMIES.items()},
        "ma_nhan": {"0": "NOT_MENTIONED", "1": "POS", "2": "NEG", "3": "NEU"},
        "nguon_va_sha256": source_checksums,
        "loc_train": {
            "so_ban_ghi_loai": len(excluded),
            "quy_tac": "Danh sách overlap hiện có, quan hệ mẫu cha và trùng/gần trùng với toàn bộ Dev/Test sau khi gộp",
            "gan_trung": "Jaccard bigram >= 0.60 hoặc containment >= 0.90 với ít nhất 6 bigram ở câu ngắn hơn",
            "chi_tiet": "ho_tro/metadata/mau_train_loai_khi_gop.jsonl",
        },
        "trung_dev_test": evaluation_overlap,
        "luu_y": [
            "Các tập Dev/Test giữ cách chia của từng nguồn. Những bản ghi đã loại khỏi Train được lưu riêng để truy vết.",
            "Nhãn nằm trong taxonomy của lĩnh vực tương ứng. Không có phép ánh xạ từ nhãn VLSP sang bốn nhãn Beauty.",
            "Beauty Services và phần VLSP bổ sung giữ nguồn gốc tổng hợp cùng provenance.",
            "Các chỉ số thực nghiệm cũ thuộc bộ dữ liệu và quy trình cũ. Tệp gộp này chưa được dùng để huấn luyện hoặc đo F1.",
        ],
    }
    outputs = {
        OUTPUT: content,
        OUTPUT_CSV: csv_content,
        ROOT / "ho_tro/metadata/vlsp2018_mo_rong.json": (json.dumps(report, ensure_ascii=False, indent=2) + "\n").encode("utf-8"),
        ROOT / "ho_tro/metadata/mau_train_loai_khi_gop.jsonl": "".join(encoded_json(r) + "\n" for r in excluded).encode("utf-8"),
    }
    for path, data in outputs.items():
        temporary = path.with_name(path.name + ".tmp")
        temporary.write_bytes(data)
        temporary.replace(path)
    print(json.dumps({"file": str(OUTPUT), "rows": len(kept), "splits": report["so_luong_theo_tap"],
                      "excluded_train": len(excluded), "dev_test_overlap": len(evaluation_overlap)}, ensure_ascii=False))


if __name__ == "__main__":
    build()
