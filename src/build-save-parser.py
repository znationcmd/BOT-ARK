import json, sys
from arkparser import WorldSave
save = WorldSave.load(sys.argv[1], lazy_properties=True)
if not save.is_asa:
    raise RuntimeError("Not ASA")
rows = {}
for obj in save.get_structures():
    if not obj.guid or not obj.class_name:
        raise RuntimeError("Missing structure identity")
    rows[str(obj.guid)] = str(obj.class_name)
    obj.evict_properties()
if save.parse_error_count:
    raise RuntimeError("Save parse errors")
print(json.dumps({"objects":save.object_count,"structures":rows},separators=(",",":")))
