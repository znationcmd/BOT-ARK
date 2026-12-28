import json
import sys
import re
import uuid
from arkparser import WorldSave

def canonical_guid(value):
    return str(uuid.UUID(str(value)))

def emit(value):
    print(json.dumps(value, separators=(",", ":")), flush=True)

try:
    save = WorldSave.load(sys.argv[1], lazy_properties=True)
    if not save.is_asa:
        emit({"error": "not_asa"})
        sys.exit(2)
    # Use the actual owning-team property, not the broad structure
    # classifier (it also accepts many world/system objects).
    structures = save.get_structures()
    container = save.container
    team_cache = getattr(container, "_classified_teams", None)
    name_cache = getattr(container, "_classified_names", None)
    tribe_names = {}
    try:
        for tribe in save.read_embedded_store().tribes:
            if isinstance(tribe.tribe_id, int) and isinstance(tribe.name, str) and tribe.name.strip():
                tribe_names[tribe.tribe_id] = tribe.name.strip()
    except Exception:
        pass  # Some hosts use sidecar tribe files instead.
    rows = {}
    candidates = set()
    missing = 0
    conflicts = 0
    for obj in structures:
        if not obj.guid or not obj.class_name:
            missing += 1
            obj.evict_properties()
            continue
        guid, cls = canonical_guid(obj.guid), str(obj.class_name)
        candidates.add(guid)
        if isinstance(team_cache, dict):
            team = team_cache.get(obj.id)
        else:
            team = obj.get_property_value("TargetingTeam")
        # ASV/ARK ownership convention: player/tribe team >= 50000.
        # Exclude reserved unclaimed/abandoned and world/system teams.
        if isinstance(team, int) and not isinstance(team, bool) and 50000 <= team < 2000000000:
            names = name_cache.get(obj.id, ()) if isinstance(name_cache, dict) else (
                obj.get_property_value("OwnerName"),
                obj.get_property_value("TamerString"),
                obj.get_property_value("TribeName"),
            )
            owner = tribe_names.get(team)
            if not owner:
                owner = next((v.strip() for v in (names[2:3] + names[:1])
                              if isinstance(v, str) and v.strip()), None)
            entry = {"class": cls, "team": team, "owner": owner[:100] if owner else None}
            if guid in rows and rows[guid] != entry:
                conflicts += 1
            rows[guid] = entry
        obj.evict_properties()
    # arkparser identifies per-row errors by GUID. Preserve those IDs in the
    # historical seen set so a later successful reparse is not a new build.
    # ActorTransforms affects coordinates, not structure identity.
    uncertain = set()
    positional_errors = 0
    unknown = 0
    guid_pattern = r"([0-9a-fA-F-]{32,36})"
    for err in save.parse_errors:
        match = re.match(r"^GUID " + guid_pattern + r":", err)
        if not match:
            match = re.match(r"^Properties for .*? \(" + guid_pattern + r"\):", err)
        if match:
            try:
                uncertain.add(canonical_guid(match.group(1)))
            except ValueError:
                unknown += 1
        elif err.startswith("ActorTransforms:"):
            positional_errors += 1
        else:
            unknown += 1
    errors = save.parse_error_count
    if missing or conflicts or unknown or len(uncertain) > max(10, len(rows) // 100):
        emit({"error": "incomplete", "parse_errors": errors,
              "missing_ids": missing, "conflicts": conflicts,
              "unknown_errors": unknown, "structures": len(rows)})
        sys.exit(2)
    for guid in uncertain:
        rows.pop(guid, None)
    emit({"objects": save.object_count, "structures": rows,
          "candidates": sorted(candidates),
          "uncertain": sorted(uncertain), "positional_errors": positional_errors})
except Exception as exc:
    emit({"error": type(exc).__name__})
    sys.exit(2)
