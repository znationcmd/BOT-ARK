# ASA mod reward catalogs
- ARK Omega Ascended (988797): https://arkcodes.com/mods/988797/ark-omega-ascended/items
- Ark Primal Chaos (932714): https://arkcodes.com/mods/932714/ark-primal-chaos/items

Classes are documented for ASA, with `_C` appended to the blueprint object class for the Shop & Auctions mailbox format. Each reward is restricted server-side to its mod's specified map. In-game confirmation is required; a mailbox response is not proof of receipt. Eggs and armor are actual item classes, not fabricated creature or cryopod payloads. Existing awards remain intact.

The pilot is scoped to the existing configured test EOS only and gives one Basic Essence on Astraeos once. Back up SQLite before migration, keep original SHOP_APP chunks unchanged, and roll back COFFRE_APP chunks plus SHA to the previous deployment if needed; do not restore an outdated SQLite backup over current player state.
