import json
import sys
from arkparser import WorldSave

def emit(value):
    print(json.dumps(value, separators=(",", ":")), flush=True)

try:
    save = WorldSave.load(sys.argv[1], lazy_properties=True)
    if not save.is_asa:
        emit({"error": "not_asa"})
        sys.exit(2)
    rows = {}
    missing = 0
    conflicts = 0
    for obj in save.get_structures():
        if not obj.guid or not obj.class_name:
            missing += 1
        else:
            guid, cls = str(obj.guid), str(obj.class_name)
            if guid in rows and rows[guid] != cls:
                conflicts += 1
            rows[guid] = cls
        obj.evict_properties()
    if save.parse_error_count or missing or conflicts:
        emit({"error": "incomplete", "parse_errors": save.parse_error_count,
              "missing_ids": missing, "conflicts": conflicts, "structures": len(rows)})
        sys.exit(2)
    emit({"objects": save.object_count, "structures": rows})
except Exception as exc:
    emit({"error": type(exc).__name__})
    sys.exit(2)
