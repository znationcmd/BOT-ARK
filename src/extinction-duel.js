'use strict';
const {SlashCommandBuilder,MessageFlags}=require('discord.js');
const db=require('./db');
const KEY='extinction_duel_v1:';
const CREATURES=[
 ['Rex','ARK classique',115,26,'🦖'],['Giganotosaurus','ARK classique',140,24,'🦖'],['Argentavis','ARK classique',90,20,'🦅'],['Wyverne','ARK classique',105,25,'🐉'],['Spinosaurus','ARK classique',112,25,'🦕'],['Thylacoleo','ARK classique',94,23,'🐾'],['Yutyrannus','ARK classique',106,23,'🦖'],['Shadowmane','ARK classique',108,26,'🐈'],
 ['Omega Rex','Omega',130,29,'✨'],['Omega Raptor','Omega',92,27,'✨'],['Omega Giga','Omega',150,30,'✨'],['Omega Wyverne','Omega',122,29,'✨'],
 ['Primal Chaos Rex','Primal Chaos',136,29,'🔥'],['Primal Chaos Raptor','Primal Chaos',102,26,'🔥'],['Primal Chaos Giga','Primal Chaos',148,30,'🔥'],['Primal Chaos Wyverne','Primal Chaos',126,28,'🔥'],
 ['Dragontopia Griffon','Dragontopia',111,27,'🪽'],['Runic Wyverne','Dragontopia',131,29,'🐉'],['Shiny Rex','Dragontopia',124,27,'💎'],
 ['Moro Rex','Moro',145,29,'👑'],['Moro Gigantophis','Moro',137,30,'🐍'],['Moro Indomitable','Moro',144,28,'⚔️'],['Moro Raptor','Moro',98,27,'🦖'],['Moro Tylosaurus','Moro',132,28,'🌊'],['Moro Nothosaurus','Moro',110,25,'🌊']
,
["Allosaurus","ARK classique",85,19,"🦖"],
["Ankylosaurus","ARK classique",91,20,"🦖"],
["Archaeopteryx","ARK classique",97,21,"🦖"],
["Baryonyx","ARK classique",103,22,"🦖"],
["Basilosaurus","ARK classique",109,23,"🦖"],
["Brontosaurus","ARK classique",115,24,"🦖"],
["Carnotaurus","ARK classique",121,25,"🦖"],
["Castoroides","ARK classique",127,19,"🦖"],
["Chalicotherium","ARK classique",133,20,"🦖"],
["Compy","ARK classique",85,21,"🦖"],
["Daeodon","ARK classique",91,22,"🦖"],
["Deinonychus","ARK classique",97,23,"🦖"],
["Dilophosaurus","ARK classique",103,24,"🦖"],
["Dimetrodon","ARK classique",109,25,"🦖"],
["Dimorphodon","ARK classique",115,19,"🦖"],
["Diplodocus","ARK classique",121,20,"🦖"],
["Dire Bear","ARK classique",127,21,"🦖"],
["Direwolf","ARK classique",133,22,"🦖"],
["Dodo","ARK classique",85,23,"🦖"],
["Doedicurus","ARK classique",91,24,"🦖"],
["Dunkleosteus","ARK classique",97,25,"🦖"],
["Equus","ARK classique",103,19,"🦖"],
["Gallimimus","ARK classique",109,20,"🦖"],
["Gigantopithecus","ARK classique",115,21,"🦖"],
["Griffin","ARK classique",121,22,"🦖"],
["Hesperornis","ARK classique",127,23,"🦖"],
["Ichthyosaurus","ARK classique",133,24,"🦖"],
["Iguanodon","ARK classique",85,25,"🦖"],
["Kairuku","ARK classique",91,19,"🦖"],
["Kaprosuchus","ARK classique",97,20,"🦖"],
["Kentrosaurus","ARK classique",103,21,"🦖"],
["Lystrosaurus","ARK classique",109,22,"🦖"],
["Mammoth","ARK classique",115,23,"🦖"],
["Manta","ARK classique",121,24,"🦖"],
["Megachelon","ARK classique",127,25,"🦖"],
["Megalania","ARK classique",133,19,"🦖"],
["Megaloceros","ARK classique",85,20,"🦖"],
["Megalodon","ARK classique",91,21,"🦖"],
["Megalosaurus","ARK classique",97,22,"🦖"],
["Megatherium","ARK classique",103,23,"🦖"],
["Mesopithecus","ARK classique",109,24,"🦖"],
["Microraptor","ARK classique",115,25,"🦖"],
["Morellatops","ARK classique",121,19,"🦖"],
["Moschops","ARK classique",127,20,"🦖"],
["Mosasaurus","ARK classique",133,21,"🦖"],
["Onyc","ARK classique",85,22,"🦖"],
["Oviraptor","ARK classique",91,23,"🦖"],
["Ovis","ARK classique",97,24,"🦖"],
["Pachy","ARK classique",103,25,"🦖"],
["Pachyrhinosaurus","ARK classique",109,19,"🦖"],
["Paraceratherium","ARK classique",115,20,"🦖"],
["Parasaur","ARK classique",121,21,"🦖"],
["Pelagornis","ARK classique",127,22,"🦖"],
["Phiomia","ARK classique",133,23,"🦖"],
["Plesiosaur","ARK classique",85,24,"🦖"],
["Procoptodon","ARK classique",91,25,"🦖"],
["Pteranodon","ARK classique",97,19,"🦖"],
["Pulmonoscorpius","ARK classique",103,20,"🦖"],
["Quetzal","ARK classique",109,21,"🦖"],
["Raptor","ARK classique",115,22,"🦖"],
["Ravager","ARK classique",121,23,"🦖"],
["Rock Drake","ARK classique",127,24,"🦖"],
["Sabertooth","ARK classique",133,25,"🦖"],
["Sarco","ARK classique",85,19,"🦖"],
["Stegosaurus","ARK classique",91,20,"🦖"],
["Tapejara","ARK classique",97,21,"🦖"],
["Terror Bird","ARK classique",103,22,"🦖"],
["Therizinosaurus","ARK classique",109,23,"🦖"],
["Titanoboa","ARK classique",115,24,"🦖"],
["Titanosaur","ARK classique",121,25,"🦖"],
["Triceratops","ARK classique",127,19,"🦖"],
["Troodon","ARK classique",133,20,"🦖"],
["Tusoteuthis","ARK classique",85,21,"🦖"],
["Woolly Rhino","ARK classique",91,22,"🦖"],
["Basilisk","ARK classique",97,23,"🦖"],
["Reaper King","ARK classique",103,24,"🦖"],
["Roll Rat","ARK classique",109,25,"🦖"],
["Bulbdog","ARK classique",115,19,"🦖"],
["Featherlight","ARK classique",121,20,"🦖"],
["Glowtail","ARK classique",127,21,"🦖"],
["Shinehorn","ARK classique",133,22,"🦖"],
["Managarmr","ARK classique",85,23,"🦖"],
["Snow Owl","ARK classique",91,24,"🦖"],
["Velonasaur","ARK classique",97,25,"🦖"],
["Gasbags","ARK classique",103,19,"🦖"],
["Gacha","ARK classique",109,20,"🦖"],
["Ferox","ARK classique",115,21,"🦖"],
["Bloodstalker","ARK classique",121,22,"🦖"],
["Magmasaur","ARK classique",127,23,"🦖"],
["Astrocetus","ARK classique",133,24,"🦖"],
["Astrodelphis","ARK classique",85,25,"🦖"],
["Maewing","ARK classique",91,19,"🦖"],
["Noglin","ARK classique",97,20,"🦖"],
["Voidwyrm","ARK classique",103,21,"🦖"],
["Dinopithecus","ARK classique",109,22,"🦖"],
["Amargasaurus","ARK classique",115,23,"🦖"],
["Sinomacrops","ARK classique",121,24,"🦖"],
["Desmodus","ARK classique",127,25,"🦖"],
["Fjordhawk","ARK classique",133,19,"🦖"],
["Andrewsarchus","ARK classique",85,20,"🦖"],
["Carcharodontosaurus","ARK classique",91,21,"🦖"],
["Rhyniognatha","ARK classique",97,22,"🦖"],
["Gigantoraptor","ARK classique",103,23,"🦖"],
["Oasisaur","ARK classique",109,24,"🦖"],
["Fasolasuchus","ARK classique",115,25,"🦖"],
["Shastasaurus","ARK classique",121,19,"🦖"],
["Ceratosaurus","ARK classique",127,20,"🦖"],
["Deinosuchus","ARK classique",133,21,"🦖"],
["Xiphactinus","ARK classique",85,22,"🦖"],
["Archelon","ARK classique",91,23,"🦖"],
["Dreadnoughtus","ARK classique",97,24,"🦖"],
["Yi Ling","ARK classique",103,25,"🦖"],
["Cosmo","ARK classique",109,19,"🦖"],
["Pyromane","ARK classique",115,20,"🦖"],
["Desolatitan","ARKOLOGY",150,30,"🦕"],
["Hapypalus","Hapypalus",115,26,"🦖"]
,
["S-Acro","S-Dino Variants",120,27,"🦖"],
["S-Allosaurus","S-Dino Variants",120,27,"🦖"],
["S-Andrewsarchus","S-Dino Variants",120,27,"🦖"],
["S-Ankylo","S-Dino Variants",120,27,"🦖"],
["S-Araneo","S-Dino Variants",120,27,"🦖"],
["S-Argentavis","S-Dino Variants",120,27,"🦖"],
["S-Basilosaurus","S-Dino Variants",120,27,"🦖"],
["S-Carcharodontosaurus","S-Dino Variants",120,27,"🦖"],
["S-Cat","S-Dino Variants",120,27,"🦖"],
["S-Casteroides","S-Dino Variants",120,27,"🦖"],
["S-Ceratosaurus","S-Dino Variants",120,27,"🦖"],
["S-Daeodon","S-Dino Variants",120,27,"🦖"],
["S-Deinonychus","S-Dino Variants",120,27,"🦖"],
["S-Deinosuchus","S-Dino Variants",120,27,"🦖"],
["S-Direbear","S-Dino Variants",120,27,"🦖"],
["S-Direwolf","S-Dino Variants",120,27,"🦖"],
["S-Desmodus","S-Dino Variants",120,27,"🦖"],
["S-Doedicurus","S-Dino Variants",120,27,"🦖"],
["S-Fasolasuchus","S-Dino Variants",120,27,"🦖"],
["S-Fenrir","S-Dino Variants",120,27,"🦖"],
["S-Gargantar","S-Dino Variants",120,27,"🦖"],
["S-Giganotosaurus","S-Dino Variants",120,27,"🦖"],
["S-Griffin","S-Dino Variants",120,27,"🦖"],
["S-Helicoprion","S-Dino Variants",120,27,"🦖"],
["S-Hesperornis","S-Dino Variants",120,27,"🦖"],
["S-Ice Wyvern","S-Dino Variants",120,27,"🦖"],
["S-Khoron","S-Dino Variants",120,27,"🦖"],
["S-Lumina","S-Dino Variants",120,27,"🦖"],
["S-Maeguana","S-Dino Variants",120,27,"🦖"],
["S-Maewing","S-Dino Variants",120,27,"🦖"],
["S-Magmasaurus","S-Dino Variants",120,27,"🦖"],
["S-Managarmr","S-Dino Variants",120,27,"🦖"],
["S-Mantis","S-Dino Variants",120,27,"🦖"],
["S-Megalodon","S-Dino Variants",120,27,"🦖"],
["S-Megalosaurus","S-Dino Variants",120,27,"🦖"],
["S-Megaraptor","S-Dino Variants",120,27,"🦖"],
["S-Mosasaurus","S-Dino Variants",120,27,"🦖"],
["S-Ossidon","S-Dino Variants",120,27,"🦖"],
["S-Otter","S-Dino Variants",120,27,"🦖"],
["S-Plesiosaur","S-Dino Variants",120,27,"🦖"],
["S-Qilin","S-Dino Variants",120,27,"🦖"],
["S-Queen Bee","S-Dino Variants",120,27,"🦖"],
["S-Rex","S-Dino Variants",120,27,"🦖"],
["S-Reaper","S-Dino Variants",120,27,"🦖"],
["S-Rhyniognatha","S-Dino Variants",120,27,"🦖"],
["S-Rockdrake","S-Dino Variants",120,27,"🦖"],
["S-Scorpion","S-Dino Variants",120,27,"🦖"],
["S-Shinehorn","S-Dino Variants",120,27,"🦖"],
["S-Snow Owl","S-Dino Variants",120,27,"🦖"],
["S-Spinosaurus","S-Dino Variants",120,27,"🦖"],
["S-Thylacoleo","S-Dino Variants",120,27,"🦖"],
["S-Therizinosaurus","S-Dino Variants",120,27,"🦖"],
["S-Trike","S-Dino Variants",120,27,"🦖"],
["S-Umbra","S-Dino Variants",120,27,"🦖"],
["S-Velonasaur","S-Dino Variants",120,27,"🦖"],
["S-Unicorn","S-Dino Variants",120,27,"🦖"],
["S-Fire Wyvern","S-Dino Variants",120,27,"🦖"],
["S-Poison Wyvern","S-Dino Variants",120,27,"🦖"],
["S-Lighting Wyvern","S-Dino Variants",120,27,"🦖"],
["S-Xeranox","S-Dino Variants",120,27,"🦖"],
["S-Yutyrannus","S-Dino Variants",120,27,"🦖"],
["S-Zuffin","S-Dino Variants",120,27,"🦖"],
["S-Dunkleosteus","S-Dino Variants",120,27,"🦖"],
["S-Mammoth","S-Dino Variants",120,27,"🦖"],
["B-Achatina","B-Dino Variants",120,27,"🦖"],
["B-Acro","B-Dino Variants",120,27,"🦖"],
["B-Allo","B-Dino Variants",120,27,"🦖"],
["B-Amargasaurus","B-Dino Variants",120,27,"🦖"],
["B-Andrewsaurus","B-Dino Variants",120,27,"🦖"],
["B-Angler","B-Dino Variants",120,27,"🦖"],
["B-Anky","B-Dino Variants",120,27,"🦖"],
["B-Archa","B-Dino Variants",120,27,"🦖"],
["B-Archelon","B-Dino Variants",120,27,"🦖"],
["B-Argy","B-Dino Variants",120,27,"🦖"],
["B-Baryonyx","B-Dino Variants",120,27,"🦖"],
["B-Basilisk","B-Dino Variants",120,27,"🦖"],
["B-Basilo","B-Dino Variants",120,27,"🦖"],
["B-Bison","B-Dino Variants",120,27,"🦖"],
["B-Bloodstalker","B-Dino Variants",120,27,"🦖"],
["B-Bunny Oviraptor","B-Dino Variants",120,27,"🦖"],
["B-Carcha","B-Dino Variants",120,27,"🦖"],
["B-Carno","B-Dino Variants",120,27,"🦖"],
["B-Castoroides","B-Dino Variants",120,27,"🦖"],
["B-Cat","B-Dino Variants",120,27,"🦖"],
["B-Cerato","B-Dino Variants",120,27,"🦖"],
["B-Chalico","B-Dino Variants",120,27,"🦖"],
["B-Chalk Golem","B-Dino Variants",120,27,"🦖"],
["B-Compy","B-Dino Variants",120,27,"🦖"],
["B-Cryolo","B-Dino Variants",120,27,"🦖"],
["B-Crystal Blood Wyvern","B-Dino Variants",120,27,"🦖"],
["B-Crystal Ember Wyvern","B-Dino Variants",120,27,"🦖"],
["B-Crystal Tropical Wyvern","B-Dino Variants",120,27,"🦖"],
["B-Giga","B-Dino Variants",120,27,"🦖"],
["B-Gigadesmodus","B-Dino Variants",120,27,"🦖"],
["B-Gigantopithecus","B-Dino Variants",120,27,"🦖"],
["B-Karkinos","B-Dino Variants",120,27,"🦖"],
["B-Megalodon","B-Dino Variants",120,27,"🦖"],
["B-Megaraptor","B-Dino Variants",120,27,"🦖"],
["B-Magmasaur","B-Dino Variants",120,27,"🦖"],
["B-Morellatops","B-Dino Variants",120,27,"🦖"],
["B-Noglin","B-Dino Variants",120,27,"🦖"],
["B-Poison Wyvern","B-Dino Variants",120,27,"🦖"],
["B-Ptero","B-Dino Variants",120,27,"🦖"],
["B-Ravager","B-Dino Variants",120,27,"🦖"],
["B-Rex","B-Dino Variants",120,27,"🦖"],
["B-Solwyn","B-Dino Variants",120,27,"🦖"],
["B-Stego","B-Dino Variants",120,27,"🦖"],
["B-Tek Giga","B-Dino Variants",120,27,"🦖"],
["B-Tek Para","B-Dino Variants",120,27,"🦖"],
["B-Tek Quetz","B-Dino Variants",120,27,"🦖"],
["B-Tek Raptor","B-Dino Variants",120,27,"🦖"],
["B-Tek Rex","B-Dino Variants",120,27,"🦖"],
["B-Tek Stego","B-Dino Variants",120,27,"🦖"],
["B-Tek Trike","B-Dino Variants",120,27,"🦖"],
["B-Veilwyn","B-Dino Variants",120,27,"🦖"],
["Runic Flame Wyvern","Runic Wyverns",120,27,"🐉"],
["Runic Venom Wyvern","Runic Wyverns",120,27,"🐉"],
["Runic Spark Wyvern","Runic Wyverns",120,27,"🐉"],
["Runic Glacial Wyvern","Runic Wyverns",120,27,"🐉"],
["Runic Quartz Wyvern","Runic Wyverns",120,27,"🐉"],
["Runic Halo Wyvern","Runic Wyverns",120,27,"🐉"],
["Runic Void Wyvern","Runic Wyverns",120,27,"🐉"],
["Runic Matrix","Runic Wyverns",120,27,"🐉"],
["Runic Ruby Wyvern","Runic Wyverns",120,27,"🐉"],
["Runic Emerald Wyvern","Runic Wyverns",120,27,"🐉"],
["Runic Sapphire Wyvern","Runic Wyverns",120,27,"🐉"],
["Ancient Runic Ghost Wyvern","Runic Wyverns",155,32,"🐉"],
["Runic Crystal Queen Bismuth","Runic Wyverns",160,32,"🐉"]
,
["M-Achatina","M-Bioshift",120,27,"🧬"],
["M-Acro","M-Bioshift",120,27,"🧬"],
["M-Angler","M-Bioshift",120,27,"🧬"],
["M-Ankylo","M-Bioshift",120,27,"🧬"],
["M-Araneo","M-Bioshift",120,27,"🧬"],
["M-Archa","M-Bioshift",120,27,"🧬"],
["M-Archelon","M-Bioshift",120,27,"🧬"],
["M-Argentavis","M-Bioshift",120,27,"🧬"],
["M-Aureliax","M-Bioshift",120,27,"🧬"],
["M-Shinehorn","M-Bioshift",120,27,"🧬"],
["M-Bison","M-Bioshift",120,27,"🧬"],
["M-Bloodstalker","M-Bioshift",120,27,"🧬"],
["M-Bulbdog","M-Bioshift",120,27,"🧬"],
["M-Carcha","M-Bioshift",120,27,"🧬"],
["M-Castoroides","M-Bioshift",120,27,"🧬"],
["M-Cat","M-Bioshift",120,27,"🧬"],
["M-Cerato","M-Bioshift",120,27,"🧬"],
["M-Cnidaria","M-Bioshift",120,27,"🧬"],
["M-Compy","M-Bioshift",120,27,"🧬"],
["M-Daeodon","M-Bioshift",120,27,"🧬"],
["M-Deinonychus","M-Bioshift",120,27,"🧬"],
["M-Deinosuchus","M-Bioshift",120,27,"🧬"],
["M-Deinotherium","M-Bioshift",120,27,"🧬"],
["M-Desmodus","M-Bioshift",120,27,"🧬"],
["M-Dimetrodon","M-Bioshift",120,27,"🧬"],
["M-Direbear","M-Bioshift",120,27,"🧬"],
["M-Doedicurus","M-Bioshift",120,27,"🧬"],
["M-Dreadnoughtus","M-Bioshift",120,27,"🧬"],
["M-Dunkleosteus","M-Bioshift",120,27,"🧬"],
["M-Equus","M-Bioshift",120,27,"🧬"],
["M-Fasolasuchus","M-Bioshift",120,27,"🧬"],
["M-Fire Wyvern","M-Bioshift",120,27,"🧬"],
["M-Frog","M-Bioshift",120,27,"🧬"],
["M-Giga","M-Bioshift",120,27,"🧬"],
["M-Gigadesmodus","M-Bioshift",120,27,"🧬"],
["M-Gigantoraptor","M-Bioshift",120,27,"🧬"],
["M-Gloon","M-Bioshift",120,27,"🧬"],
["M-Grand Tortugar","M-Bioshift",120,27,"🧬"],
["M-Griffin","M-Bioshift",120,27,"🧬"],
["M-Helicoprion","M-Bioshift",120,27,"🧬"],
["M-Ice Wyvern","M-Bioshift",120,27,"🧬"],
["M-Ichthyornis","M-Bioshift",120,27,"🧬"],
["M-Karkinos","M-Bioshift",120,27,"🧬"],
["M-Lightning Wyvern","M-Bioshift",120,27,"🧬"],
["M-Liopleurodon","M-Bioshift",120,27,"🧬"],
["M-Lymantria","M-Bioshift",120,27,"🧬"],
["M-Maeguana","M-Bioshift",120,27,"🧬"],
["M-Magmasaur","M-Bioshift",120,27,"🧬"],
["M-Managarmr","M-Bioshift",120,27,"🧬"],
["M-Mantis","M-Bioshift",120,27,"🧬"],
["M-Megalania","M-Bioshift",120,27,"🧬"],
["M-Megalodon","M-Bioshift",120,27,"🧬"],
["M-Megalosaurus","M-Bioshift",120,27,"🧬"],
["M-Megaraptor","M-Bioshift",120,27,"🧬"],
["M-Megatherium","M-Bioshift",120,27,"🧬"],
["M-Microraptor","M-Bioshift",120,27,"🧬"],
["M-Mini Mystro","M-Bioshift",120,27,"🧬"],
["M-Mosa","M-Bioshift",120,27,"🧬"],
["M-Ossidon","M-Bioshift",120,27,"🧬"],
["M-Ovis","M-Bioshift",120,27,"🧬"],
["M-Pachy","M-Bioshift",120,27,"🧬"],
["M-Palaeoctopus","M-Bioshift",120,27,"🧬"],
["M-Parrot","M-Bioshift",120,27,"🧬"],
["M-Pegomastax","M-Bioshift",120,27,"🧬"],
["M-Pelagornis","M-Bioshift",120,27,"🧬"],
["M-Phiomia","M-Bioshift",120,27,"🧬"],
["M-Phoenix","M-Bioshift",120,27,"🧬"],
["M-Piranha","M-Bioshift",120,27,"🧬"],
["M-Poison Wyvern","M-Bioshift",120,27,"🧬"],
["M-Pteranodon","M-Bioshift",120,27,"🧬"],
["M-Purlovia","M-Bioshift",120,27,"🧬"],
["M-Quetzal","M-Bioshift",120,27,"🧬"],
["M-Raptor","M-Bioshift",120,27,"🧬"],
["M-Ravager","M-Bioshift",120,27,"🧬"],
["M-Rex","M-Bioshift",120,27,"🧬"],
["M-Rhino","M-Bioshift",120,27,"🧬"],
["M-Rhynio","M-Bioshift",120,27,"🧬"],
["M-Rock Drake","M-Bioshift",120,27,"🧬"],
["M-Saber","M-Bioshift",120,27,"🧬"],
["M-Shasta","M-Bioshift",120,27,"🧬"],
["M-Snow Owl","M-Bioshift",120,27,"🧬"],
["M-Spino","M-Bioshift",120,27,"🧬"],
["M-Tapejara","M-Bioshift",120,27,"🧬"],
["M-Theri","M-Bioshift",120,27,"🧬"],
["M-Thorny Dragon","M-Bioshift",120,27,"🧬"],
["M-Thyla","M-Bioshift",120,27,"🧬"],
["M-Trilobite","M-Bioshift",120,27,"🧬"],
["M-Troodon","M-Bioshift",120,27,"🧬"],
["M-Tusoteuthis","M-Bioshift",120,27,"🧬"],
["M-Veilwyn","M-Bioshift",120,27,"🧬"],
["M-Velo","M-Bioshift",120,27,"🧬"],
["M-Xipha","M-Bioshift",120,27,"🧬"],
["M-Yi Ling","M-Bioshift",120,27,"🧬"],
["M-Onyc","M-Bioshift",120,27,"🧬"],
["M-Boaratos","M-Bioshift",120,27,"🧬"],
["M-Vulture","M-Bioshift",120,27,"🧬"],
["Mystro","M-Bioshift",165,32,"👑"],
["Legacy Rex","Ez's Dino Variants",115,26,"🦖"],
["Legacy Allosaurus","Ez's Dino Variants",115,26,"🦖"],
["Legacy Ankylosaurus","Ez's Dino Variants",115,26,"🦖"],
["Legacy Argentavis","Ez's Dino Variants",115,26,"🦖"],
["Legacy Brontosaurus","Ez's Dino Variants",115,26,"🦖"],
["Legacy Brachiosaurus","Ez's Dino Variants",115,26,"🦖"],
["Legacy Carnotaurus","Ez's Dino Variants",115,26,"🦖"],
["Legacy Daeodon","Ez's Dino Variants",115,26,"🦖"],
["Legacy Dilophosaurus","Ez's Dino Variants",115,26,"🦖"],
["Legacy Dire Bear","Ez's Dino Variants",115,26,"🦖"],
["Legacy Giganotosaurus","Ez's Dino Variants",115,26,"🦖"],
["Magma Rex","Ez's Dino Variants",115,26,"🦖"],
["Magma Allosaurus","Ez's Dino Variants",115,26,"🦖"],
["Magma Ankylosaurus","Ez's Dino Variants",115,26,"🦖"],
["Swamp Allosaurus","Ez's Dino Variants",115,26,"🦖"],
["Swamp Brontosaurus","Ez's Dino Variants",115,26,"🦖"],
["Swamp Carnotaurus","Ez's Dino Variants",115,26,"🦖"],
["Swamp Daeodon","Ez's Dino Variants",115,26,"🦖"],
["Swamp Dilophosaurus","Ez's Dino Variants",115,26,"🦖"],
["Swamp Dire Bear","Ez's Dino Variants",115,26,"🦖"],
["Swamp Giganotosaurus","Ez's Dino Variants",115,26,"🦖"],
["Cave Ankylosaurus","Ez's Dino Variants",115,26,"🦖"],
["Cave Carnotaurus","Ez's Dino Variants",115,26,"🦖"],
["Cave Dire Bear","Ez's Dino Variants",115,26,"🦖"],
["Arctic Argentavis","Ez's Dino Variants",115,26,"🦖"],
["Arctic Dire Bear","Ez's Dino Variants",115,26,"🦖"],
["Z-Thyla","Z-Dino Variants",115,26,"🦖"],
["Z-Tiger Thyla","Z-Dino Variants",115,26,"🦖"],
["Z-Ovis","Z-Dino Variants",115,26,"🦖"],
["Z-Jerboa","Z-Dino Variants",115,26,"🦖"],
["Z-Bary","Z-Dino Variants",115,26,"🦖"],
["Z-Direbear","Z-Dino Variants",115,26,"🦖"],
["Z-Dimetrodon","Z-Dino Variants",115,26,"🦖"],
["Z-Iguanadon","Z-Dino Variants",115,26,"🦖"],
["Z-Shinehorn","Z-Dino Variants",115,26,"🦖"],
["Z-Glowtail","Z-Dino Variants",115,26,"🦖"],
["Z-Ravager","Z-Dino Variants",115,26,"🦖"],
["Z-Aberrant Deinosuchus","Z-Dino Variants",115,26,"🦖"],
["Z-Aberrant Cera","Z-Dino Variants",115,26,"🦖"],
["Z-Aberrant Bary","Z-Dino Variants",115,26,"🦖"],
["Z-Aberrant Iguanodon","Z-Dino Variants",115,26,"🦖"],
["Z-Aberrant Wilddog Hyaenodon","Z-Dino Variants",115,26,"🦖"],
["Z-Aberrant Moth","Z-Dino Variants",115,26,"🦖"],
["Z-Dung Beetle","Z-Dino Variants",115,26,"🦖"]
].map(([name,family,hp,attack,emoji],id)=>({id,name,family,hp,attack,emoji}));
const commands=()=>[
 new SlashCommandBuilder().setName('extinction-duel').setDescription('Voir tes cartes EXTINCTION DUEL'),
 new SlashCommandBuilder().setName('extinction-booster').setDescription('Ouvrir un booster gratuit toutes les 12 heures'),
 new SlashCommandBuilder().setName('extinction-defier').setDescription('Défier un joueur dans EXTINCTION DUEL').addUserOption(o=>o.setName('joueur').setDescription('Ton adversaire').setRequired(true))
,new SlashCommandBuilder().setName('extinction-echange').setDescription('Proposer un échange de cartes à un joueur').addUserOption(o=>o.setName('joueur').setDescription('Partenaire').setRequired(true)).addIntegerOption(o=>o.setName('donner').setDescription('Numéro de ta carte').setRequired(true).setAutocomplete(true)).addIntegerOption(o=>o.setName('recevoir').setDescription('Carte demandée').setRequired(true).setAutocomplete(true))
].map(c=>c.setDMPermission(false));
async function get(k){const r=await db.one('SELECT value FROM ark_system WHERE key=$1',[KEY+k]);try{return JSON.parse(r?.value||'null')}catch{return null}}
async function set(k,v){await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[KEY+k,JSON.stringify(v)])}
const starter=()=>({cards:[0,2,5],lastBooster:0,wins:0,losses:0});
async function profile(id){let p=await get('user:'+id);let changed=!p;if(!p)p=starter();if(id==='934837160199200868'){for(const c of CREATURES)if(!p.cards.includes(c.id)){p.cards.push(c.id);changed=true}}if(changed)await set('user:'+id,p);return p}
const card=id=>CREATURES[id];
const draw=()=>Math.floor(Math.random()*CREATURES.length);
const button=(id,label,style=2,disabled=false)=>({type:2,custom_id:'extduel:'+id,label,style,disabled});
const actions=(g)=>[{type:1,components:[button(g.id+':attack','⚔️ Attaquer',1),button(g.id+':guard','🛡️ Défendre',2),button(g.id+':special','✨ Spécial',3),button(g.id+':switch','🔄 Changer',2)]}];
function view(g){
 const content='🃏 **EXTINCTION DUEL — 3 CONTRE 3**\n'+g.players.map(p=>'<@'+p.id+'> · '+(p.team?p.team.map((c,n)=>(n===p.active?'▶ ':'')+card(c.id).name+' ❤️ '+c.hp).join(' | '):'Équipe à choisir')).join('\n')+'\n\n'+(g.log||'');
 let components=[];
 if(g.phase==='invite')components=[{type:1,components:[button(g.id+':accept','Accepter le défi',3),button(g.id+':decline','Refuser',4)]}];
 if(g.phase==='select')components=[{type:1,components:[button(g.id+':choose','Choisir mes 3 cartes',1)]}];
 if(g.phase==='play')components=actions(g);
 const fields=g.players.map((p,n)=>({name:(n===0?'🔴 ÉQUIPE 1':'🔵 ÉQUIPE 2'),value:'<@'+p.id+'>\n'+(p.team?p.team.map((c,j)=>{const max=card(c.id).hp,filled=Math.ceil(c.hp/max*10);return (j===p.active?'⚔️ ':'')+card(c.id).emoji+' **'+card(c.id).name+'**\n'+(c.hp?'🟩'.repeat(filled)+'⬛'.repeat(10-filled):'☠️ Éliminée')+' '+c.hp+'/'+max+' PV'}).join('\n\n'):'Équipe à choisir'),inline:false}));
 return {content:null,embeds:[{title:'⚔️ EXTINCTION DUEL | ARÈNE 3 VS 3',color:g.phase==='done'?0xe6b450:0x7928ca,description:g.phase==='play'?'🎯 **Tour de <@'+g.players[g.turn].id+'>**':'**'+({invite:'Défi en attente',select:'Composition des équipes',done:'Combat terminé'}[g.phase]||'Arène')+'**',fields:[...fields,{name:'📜 Journal du combat',value:g.log||'En attente…'}],footer:{text:'CMD EXTINCTION • Les cartes restent dans ta collection'}}],components,allowedMentions:{parse:[]}}
}

function collectionView(p,page=0){const ids=[...new Set(p.cards)].sort((a,b)=>a-b),pages=Math.max(1,Math.ceil(ids.length/15));page=Math.min(page,pages-1);return {content:null,embeds:[{title:'🃏 EXTINCTION DUEL — COLLECTION',color:0x7928ca,description:ids.slice(page*15,page*15+15).map(id=>{const c=card(id);return c?'**#'+id+' '+c.name+'** · '+c.family+' · ❤️ '+c.hp+' · ⚔️ '+c.attack:''}).join('\n')||'Collection vide',footer:{text:ids.length+'/'+CREATURES.length+' cartes distinctes • Page '+(page+1)+'/'+pages}}],components:[{type:1,components:[button('catalog:'+(page-1),'Précédent',2,page===0),button('catalog:'+(page+1),'Suivant',2,page===pages-1)]}]}}

async function handle(i){
 if(i.isAutocomplete()&&i.commandName==='extinction-echange'){const q=String(i.options.getFocused()).toLowerCase();await i.respond(CREATURES.filter(c=>(c.name+' '+c.family+' '+c.id).toLowerCase().includes(q)).slice(0,25).map(c=>({name:c.name.slice(0,100),value:c.id})));return true}
 if(i.isButton()&&i.customId.startsWith('extduel:catalog:')){const page=Math.max(0,Number(i.customId.split(':')[2])||0);await i.deferUpdate();const p=await db.tx(async()=>{await db.query('SELECT pg_advisory_xact_lock(82736419)');return profile(i.user.id)});await i.editReply(collectionView(p,page));return true}

 if(i.channelId==='1587202726117376193'&&i.isButton()&&i.customId==='extduel:panel:challenge'){await i.reply({content:'⚔️ Sélectionne ton adversaire.',flags:MessageFlags.Ephemeral,components:[{type:1,components:[{type:5,custom_id:'extduel:challenge-user',placeholder:'Choisir un joueur',min_values:1,max_values:1}]}]});return true}
 if(i.channelId==='1587202726117376193'&&i.isUserSelectMenu()&&i.customId==='extduel:challenge-user'){const other=i.users.first();if(!other||other.bot||other.id===i.user.id){await i.reply({content:'Choisis un autre joueur humain.',flags:MessageFlags.Ephemeral});return true}await i.deferUpdate();const g={id:i.id,guild:i.guildId,players:[{id:i.user.id},{id:other.id}],turn:0,created:Date.now(),phase:'invite',log:'<@'+other.id+'> est invité à combattre.'};await set('game:'+g.id,g);const m=await i.channel.send({...view(g),content:'⚔️ <@'+other.id+'>, un joueur te défie !',allowedMentions:{users:[other.id]}});g.messageId=m.id;await set('game:'+g.id,g);await i.editReply({content:'Défi publié !',components:[]});return true}

 if(i.isButton()&&i.customId.startsWith('extduel:panel:')){
  const action=i.customId.split(':')[2];
  if(action==='collection'&&['1587202726117376193','1587203226338594960'].includes(i.channelId)){await i.deferReply({flags:MessageFlags.Ephemeral});const p=await db.tx(async()=>{await db.query('SELECT pg_advisory_xact_lock(82736419)');return profile(i.user.id)});const counts={};for(const id of p.cards)counts[id]=(counts[id]||0)+1;await i.editReply(collectionView(p));return true}
  if(action==='booster'&&i.channelId==='1587203508988547132'){await i.deferReply({flags:MessageFlags.Ephemeral});const result=await db.tx(async()=>{await db.query('SELECT pg_advisory_xact_lock(82736419)');const p=await profile(i.user.id),now=Date.now();if(now-p.lastBooster<43200000)return '⏳ Booster disponible dans '+Math.ceil((43200000-now+p.lastBooster)/3600000)+' h.';const won=[draw(),draw(),draw()];p.cards.push(...won);p.lastBooster=now;await set('user:'+i.user.id,p);return '🎁 **Tes nouvelles cartes**\n'+won.map(id=>card(id).emoji+' '+card(id).name).join('\n')});await i.editReply(result);return true}
  await i.reply({content:'Action indisponible.',flags:MessageFlags.Ephemeral});return true
 }

 if(!(i.isChatInputCommand()&&i.commandName.startsWith('extinction-'))&&!((i.isButton()||i.isStringSelectMenu())&&i.customId.startsWith('extduel:')))return false;
 return db.tx(async()=>{await db.query('SELECT pg_advisory_xact_lock(82736419)');return handleLocked(i)});
}
async function handleLocked(i){
 const command=i.isChatInputCommand()&&['extinction-duel','extinction-booster','extinction-defier','extinction-echange'].includes(i.commandName),press=(i.isButton()||i.isStringSelectMenu())&&i.customId.startsWith('extduel:');
 if(!command&&!press)return false;
 const channels={'extinction-duel':'1587202726117376193','extinction-defier':'1587202726117376193','extinction-echange':'1587203226338594960','extinction-booster':'1587203508988547132'};
 const expected=command?channels[i.commandName]:i.customId.startsWith('extduel:trade:')?'1587203226338594960':'1587202726117376193';
 if(expected&&i.channelId!==expected){await i.reply({content:'Utilise le salon <#'+expected+'> pour cette action.',flags:MessageFlags.Ephemeral});return true}

 if(!i.guildId){await i.reply({content:'Jeu disponible uniquement sur le serveur Discord.',flags:MessageFlags.Ephemeral});return true}
 try{

 if(command&&i.commandName==='extinction-echange'){
  const other=i.options.getUser('joueur',true),give=i.options.getInteger('donner',true),take=i.options.getInteger('recevoir',true);
  if(other.bot||other.id===i.user.id||give===take||!card(give)||!card(take)){await i.reply({content:'Échange invalide.',flags:MessageFlags.Ephemeral});return true}
  const a=await profile(i.user.id),b=await profile(other.id);
  if(!a.cards.includes(give)||!b.cards.includes(take)){await i.reply({content:'Les cartes demandées ne sont pas disponibles.',flags:MessageFlags.Ephemeral});return true}
  const t={id:i.id,guild:i.guildId,from:i.user.id,to:other.id,give,take,expires:Date.now()+86400000,status:'pending'};
  await set('trade:'+t.id,t);
  await i.reply({content:'🤝 **EXTINCTION DUEL — ÉCHANGE**\n<@'+t.from+'> propose **'+card(give).name+'** contre **'+card(take).name+'** à <@'+t.to+'>.\nExpiration : 24 heures.',components:[{type:1,components:[button('trade:'+t.id+':accept','Accepter',3),button('trade:'+t.id+':reject','Refuser / Annuler',4)]}],allowedMentions:{users:[t.to]}});return true
 }
 if(press&&i.customId.startsWith('extduel:trade:')){
  const [, ,id,action]=i.customId.split(':'),t=await get('trade:'+id);
  if(!t||t.guild!==i.guildId||t.status!=='pending'||Date.now()>t.expires){await i.reply({content:'Offre expirée ou déjà traitée.',flags:MessageFlags.Ephemeral});return true}
  if((action==='accept'&&i.user.id!==t.to)||(action==='reject'&&![t.from,t.to].includes(i.user.id))||!['accept','reject'].includes(action)){await i.reply({content:'Tu ne peux pas valider cette offre.',flags:MessageFlags.Ephemeral});return true}
  if(action==='reject'){t.status='cancelled';await set('trade:'+id,t);await i.update({content:'❌ Échange refusé ou annulé.',components:[]});return true}
  const a=await profile(t.from),b=await profile(t.to);
  if(!a.cards.includes(t.give)||!b.cards.includes(t.take)){t.status='unavailable';await set('trade:'+id,t);await i.update({content:'⚠️ Une carte n’est plus disponible. Échange annulé.',components:[]});return true}
  a.cards.splice(a.cards.indexOf(t.give),1);b.cards.splice(b.cards.indexOf(t.take),1);a.cards.push(t.take);b.cards.push(t.give);
  await set('user:'+t.from,a);await set('user:'+t.to,b);t.status='accepted';await set('trade:'+id,t);
  await i.update({content:'✅ **Échange effectué !**\n<@'+t.from+'> reçoit **'+card(t.take).name+'**.\n<@'+t.to+'> reçoit **'+card(t.give).name+'**.',components:[],allowedMentions:{parse:[]}});return true
 }
 if(command&&i.commandName==='extinction-duel'){const p=await profile(i.user.id);await i.reply({...collectionView(p),flags:MessageFlags.Ephemeral});return true}
 if(command&&i.commandName==='extinction-booster'){const p=await profile(i.user.id),now=Date.now(),wait=43200000-(now-p.lastBooster);if(wait>0){await i.reply({content:'⏳ Prochain booster dans '+Math.ceil(wait/3600000)+' h.',flags:MessageFlags.Ephemeral});return true}const won=[draw(),draw(),draw()];p.cards.push(...won);p.lastBooster=now;await set('user:'+i.user.id,p);await i.reply({content:'🎁 **Booster EXTINCTION DUEL**\n'+won.map(id=>card(id).emoji+' **'+card(id).name+'** ('+card(id).family+')').join('\n'),flags:MessageFlags.Ephemeral});return true}
 if(command&&i.commandName==='extinction-defier'){
 const other=i.options.getUser('joueur',true);if(other.bot||other.id===i.user.id){await i.reply({content:'Choisis un autre joueur humain.',flags:MessageFlags.Ephemeral});return true}
 const g={id:i.id,guild:i.guildId,players:[{id:i.user.id},{id:other.id}],turn:0,created:Date.now(),phase:'invite',log:'<@'+other.id+'> est invité à combattre.'};await set('game:'+g.id,g);await i.reply(view(g));return true}
 if(press){
 const [id,action]=i.customId.slice(8).split(':'),g=await get('game:'+id),deny=content=>i.reply({content,flags:MessageFlags.Ephemeral});
 if(!g||!g.phase||g.guild!==i.guildId||g.phase==='done'||Date.now()-g.created>86400000){await deny('Duel terminé ou expiré.');return true}
 const p=g.players.find(x=>x.id===i.user.id);if(!p){await deny('Tu ne participes pas à ce duel.');return true}
 if(g.phase==='invite'&&['accept','decline'].includes(action)){if(p!==g.players[1]){await deny('Seul le joueur invité peut répondre.');return true}g.phase=action==='accept'?'select':'done';g.log=action==='accept'?'Choisissez vos trois cartes.':'Défi refusé.'}
 else if(g.phase==='select'&&action==='choose'){const profileData=await profile(p.id);const ids=[...new Set(profileData.cards)];if(ids.length<3){await deny('Il faut trois cartes différentes.');return true}await i.reply({content:'Sélectionne trois cartes différentes.',flags:MessageFlags.Ephemeral,components:[{type:1,components:[{type:3,custom_id:'extduel:'+id+':team',min_values:3,max_values:3,options:ids.slice(0,25).map(x=>({label:card(x).name,value:String(x)}))}]}]});return true}
 else if(g.phase==='select'&&action==='team'&&i.isStringSelectMenu()){const ids=i.values.map(Number),pr=await profile(p.id);if(ids.length!==3||new Set(ids).size!==3||ids.some(x=>!pr.cards.includes(x))){await deny('Équipe invalide.');return true}p.team=ids.map(x=>({id:x,hp:card(x).hp,guard:false,special:false}));p.active=0;if(g.players.every(x=>x.team)){g.phase='play';g.log='Le combat commence !'}await set('game:'+id,g);await i.update({content:'Équipe enregistrée !',components:[]});const channel=await i.client.channels.fetch(i.channelId);const m=await channel.messages.fetch(g.id===id?g.messageId:'').catch(()=>null);if(m)await m.edit(view(g));return true}
 else if(g.phase==='play'){if(p!==g.players[g.turn]){await deny('Ce n’est pas ton tour.');return true}const q=g.players[1-g.turn],a=p.team[p.active],b=q.team[q.active];if(action==='switch'){const n=p.team.findIndex((x,n)=>n!==p.active&&x.hp>0);if(n<0){await deny('Aucune autre carte disponible.');return true}p.active=n;g.log='🔄 Changement de créature.'}else if(action==='guard'){a.guard=true;g.log='🛡️ Défense activée.'}else if(['attack','special'].includes(action)){if(action==='special'&&a.special){await deny('Pouvoir spécial déjà utilisé par cette carte.');return true}if(action==='special')a.special=true;const damage=Math.floor(card(a.id).attack*(action==='special'?1.5:1)*(b.guard?0.5:1));b.hp=Math.max(0,b.hp-damage);b.guard=false;g.log='⚔️ '+damage+' dégâts !';if(!b.hp){const next=q.team.findIndex(x=>x.hp>0);if(next<0){g.phase='done';g.log+='\n🏆 <@'+p.id+'> gagne !';const w=await profile(p.id),l=await profile(q.id);w.wins++;l.losses++;await set('user:'+p.id,w);await set('user:'+q.id,l)}else q.active=next}}else{await deny('Action invalide.');return true}g.turn=1-g.turn}
 else{await deny('Action indisponible.');return true}
 g.messageId=i.message.id;await set('game:'+id,g);await i.update(view(g));return true}

