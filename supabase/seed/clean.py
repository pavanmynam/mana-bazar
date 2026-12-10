# Clean India products from Open Food / Beauty / Products Facts into Mee Bazar master rows.
import json, re, sys, collections
SRC = sys.argv[1]; OUT = sys.argv[2]

def tags(p): return set(p.get('categories_tags') or p.get('categories') or [])

# (category_id, type, emoji) from the product's category tags. None = skip.
FOOD_RULES = [
  (('en:alcoholic-beverages', 'en:beers', 'en:wines', 'en:spirits'), None),
  (('en:cigarettes', 'en:tobacco-products', 'en:tobacco'), None),
  (('en:paneer',), ('dairy', 'Paneer & Cheese', '🧀')),
  (('en:cheeses',), ('dairy', 'Paneer & Cheese', '🧀')),
  (('en:yogurts', 'en:curds', 'en:fermented-milk-products', 'en:dahi', 'en:lassi', 'en:buttermilks'), ('dairy', 'Curd & Buttermilk', '🥣')),
  (('en:ghee', 'en:clarified-butters', 'en:butters', 'en:dairy-spreads'), ('dairy', 'Butter & Ghee', '🧈')),
  (('en:ice-creams', 'en:frozen-desserts', 'en:ice-creams-and-sorbets'), ('dairy', 'Ice Cream', '🍨')),
  (('en:milks', 'en:milks-liquid-and-powder', 'en:flavoured-milks', 'en:milk-drinks'), ('dairy', 'Milk & Milk Drinks', '🥛')),
  (('en:dairies',), ('dairy', 'Dairy', '🥛')),
  (('en:indian-sweets', 'en:mithai', 'en:halwa', 'en:laddoo', 'en:barfi'), ('sweets', 'Indian Sweets', '🍬')),
  (('en:chocolates', 'en:chocolate-candies', 'en:candies', 'en:confectioneries', 'en:chewing-gum', 'en:lollipops'), ('supermarket', 'Chocolates & Candies', '🍫')),
  (('en:breads', 'en:sliced-breads', 'en:buns', 'en:pav'), ('bakery', 'Bread & Buns', '🍞')),
  (('en:cakes', 'en:pastries', 'en:muffins', 'en:sponge-cakes', 'en:rusks'), ('bakery', 'Cakes & Rusk', '🍰')),
  (('en:biscuits', 'en:cookies', 'en:biscuits-and-cakes', 'en:crackers', 'en:wafers'), ('supermarket', 'Biscuits & Cookies', '🍪')),
  (('en:instant-noodles', 'en:noodles', 'en:pastas', 'en:vermicelli'), ('supermarket', 'Noodles & Pasta', '🍜')),
  (('en:breakfast-cereals', 'en:mueslis', 'en:oat-flakes', 'en:rolled-oats', 'en:cornflakes'), ('supermarket', 'Breakfast & Oats', '🥣')),
  (('en:chips-and-fries', 'en:crisps', 'en:salty-snacks', 'en:appetizers', 'en:namkeen', 'en:popcorn', 'en:extruded-snacks'), ('supermarket', 'Chips & Namkeen', '🍟')),
  (('en:teas', 'en:tea-bags', 'en:green-teas', 'en:coffees', 'en:instant-coffees', 'en:coffee-drinks'), ('grocery', 'Tea & Coffee', '☕')),
  (('en:energy-drinks', 'en:sodas', 'en:carbonated-drinks', 'en:colas', 'en:juices', 'en:fruit-juices', 'en:nectars', 'en:waters', 'en:fruit-based-beverages', 'en:sweetened-beverages', 'en:beverages'), ('supermarket', 'Drinks & Juices', '🥤')),
  (('en:pickles', 'en:pickled-vegetables'), ('grocery', 'Pickles', '🫙')),
  (('en:spices', 'en:spice-mixes', 'en:masalas', 'en:garam-masala', 'en:chili-powders', 'en:turmerics', 'en:seasonings'), ('grocery', 'Masala & Spices', '🌶️')),
  (('en:salts', 'en:table-salts'), ('grocery', 'Salt & Sugar', '🧂')),
  (('en:sugars', 'en:jaggery', 'en:sweeteners'), ('grocery', 'Salt & Sugar', '🧂')),
  (('en:vegetable-oils', 'en:cooking-oils', 'en:sunflower-oils', 'en:mustard-oils', 'en:groundnut-oils', 'en:olive-oils', 'en:fats'), ('grocery', 'Oils', '🫗')),
  (('en:rices', 'en:basmati-rices', 'en:poha', 'en:flattened-rice'), ('grocery', 'Rice & Poha', '🍚')),
  (('en:flours', 'en:wheat-flours', 'en:atta', 'en:semolinas', 'en:besan', 'en:gram-flours', 'en:cereal-flours'), ('grocery', 'Atta & Flours', '🌾')),
  (('en:pulses', 'en:legumes', 'en:lentils', 'en:dals', 'en:chickpeas', 'en:beans'), ('grocery', 'Dals & Pulses', '🫘')),
  (('en:nuts', 'en:dried-fruits', 'en:almonds', 'en:cashew-nuts', 'en:raisins', 'en:dates'), ('grocery', 'Dry Fruits', '🥜')),
  (('en:honeys', 'en:jams', 'en:spreads', 'en:peanut-butters', 'en:sweet-spreads'), ('supermarket', 'Jams, Honey & Spreads', '🍯')),
  (('en:sauces', 'en:ketchup', 'en:tomato-sauces', 'en:mayonnaises', 'en:condiments', 'en:vinegars', 'en:chutneys'), ('supermarket', 'Sauces & Ketchup', '🍅')),
  (('en:baby-foods', 'en:baby-milks', 'en:infant-formulas'), ('supermarket', 'Baby Food', '🍼')),
  (('en:frozen-foods',), ('supermarket', 'Frozen Food', '🧊')),
  (('en:meals', 'en:ready-meals', 'en:instant-meals', 'en:soups', 'en:ready-to-cook'), ('supermarket', 'Ready to Cook', '🍲')),
  (('en:dietary-supplements', 'en:protein-powders', 'en:health-drinks', 'en:malted-drinks'), ('supermarket', 'Health Drinks', '💪')),
  (('en:snacks', 'en:sweet-snacks'), ('supermarket', 'Snacks', '🍿')),
  (('en:vegetables', 'en:fresh-vegetables', 'en:fruits', 'en:fresh-fruits', 'en:leaf-vegetables'), ('fruits', 'Fruits & Vegetables', '🥬')),
]
BEAUTY_RULES = [
  (('en:toothpastes', 'en:toothbrushes', 'en:mouthwashes', 'en:oral-care'), ('supermarket', 'Oral Care', '🪥')),
  (('en:shampoos', 'en:conditioners', 'en:hair', 'en:hair-oils', 'en:hair-colors', 'en:hair-care'), ('supermarket', 'Hair Care', '🧴')),
  (('en:soaps', 'en:shower-gels', 'en:body-washes', 'en:handwash', 'en:hand-washes'), ('supermarket', 'Soap & Body Wash', '🧼')),
  (('en:deodorants', 'en:perfumes', 'en:talcs', 'en:talcum-powders'), ('supermarket', 'Deo & Talc', '🌸')),
  (('en:sanitary-pads', 'en:feminine-hygiene'), ('supermarket', 'Feminine Care', '🌸')),
  (('en:shaving', 'en:razors', 'en:shaving-creams'), ('supermarket', 'Shaving', '🪒')),
]
OPF_RULES = [
  (('en:tobacco-products', 'en:cigarettes', 'en:alcoholic-beverages'), None),
  (('en:detergents', 'en:liquid-detergent', 'en:household-chemicals', 'en:dishwashing', 'en:cleaning', 'en:household-supplies', 'en:toilet-cleaners', 'en:floor-cleaners'), ('supermarket', 'Cleaning & Household', '🧽')),
  (('en:diapering', 'en:diapers', 'en:baby-toddler'), ('supermarket', 'Baby Care', '👶')),
  (('en:ayurvedic-medicine', 'en:health-care', 'en:medicines', 'en:first-aid'), ('medical', 'Ayurvedic & OTC', '💊')),
  (('en:usb-cables', 'en:electronics-accessories', 'en:electronics', 'en:batteries', 'en:chargers', 'en:earphones'), ('electronics', 'Accessories', '🔌')),
  (('en:office-supplies', 'en:office-instruments', 'en:general-office-supplies', 'en:pens', 'en:notebooks'), ('stationery', 'Office & School', '✏️')),
  (('en:health-beauty', 'en:personal-care'), ('supermarket', 'Personal Care', '🧴')),
]

def classify(p, src):
    t = {x.lower() for x in tags(p)}
    rules = {'off': FOOD_RULES, 'obf': BEAUTY_RULES + [((), ('supermarket', 'Personal Care', '🧴'))], 'opf': OPF_RULES}[src]
    for keys, res in rules:
        if not keys or t & set(keys): return res if res is not None else False
    if src == 'off': return ('supermarket', 'Packed Food', '📦')
    return None  # unknown non-food: skip

UNIT = {'g': 'g', 'gm': 'g', 'gms': 'g', 'gr': 'g', 'gram': 'g', 'grams': 'g', 'grm': 'g', 'kg': 'kg', 'kgs': 'kg',
        'ml': 'ml', 'mls': 'ml', 'l': 'L', 'lt': 'L', 'ltr': 'L', 'ltrs': 'L', 'litre': 'L', 'liter': 'L', 'litres': 'L',
        'pc': 'pc', 'pcs': 'pcs', 'piece': 'pc', 'pieces': 'pcs', 'n': 'pc', 'nos': 'pcs', 'units': 'pcs', 'unit': 'unit', 'sachets': 'pcs', 'tablets': 'tablets', 'capsules': 'capsules'}
def fmt(n):
    n = float(n); return str(int(n)) if n == int(n) else ('%g' % n)
def unit_of(q):
    s = str(q or '').strip().lower().replace(',', '.')
    m = re.match(r'^(\d+)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*([a-z]+)', s)
    if m and m.group(3) in UNIT:
        return f'{m.group(1)} x {fmt(m.group(2))} {UNIT[m.group(3)]}'
    m = re.match(r'^(\d+(?:\.\d+)?)\s*([a-z]+)\b', s)
    if not m or m.group(2) not in UNIT: return None
    n, u = float(m.group(1)), UNIT[m.group(2)]
    if n <= 0 or n > 100000: return None
    if u == 'g' and n >= 1000 and n % 1000 == 0: n, u = n / 1000, 'kg'
    if u == 'ml' and n >= 1000 and n % 1000 == 0: n, u = n / 1000, 'L'
    if u == 'pc' and n > 1: u = 'pcs'
    return f'{fmt(n)} {u}'

def tidy(s):
    s = re.sub(r'\s+', ' ', str(s or '')).strip(' -,.|')
    if not re.search(r'[A-Za-z]', s): return ''
    if s.isupper() or s.islower():
        s = ' '.join(w if (len(w) <= 3 and w.isupper() and s.isupper() and False) else w[:1].upper() + w[1:].lower() for w in s.split(' '))
    return s
def name_of(p):
    n = p.get('product_name_en') or p.get('product_name')
    if isinstance(n, dict): n = n.get('en') or n.get('main') or next(iter(n.values()), '')
    n = tidy(n)
    if len(n) < 3: return ''
    br = p.get('brands') or ''
    b = (br[0] if isinstance(br, list) and br else str(br)).split(',')[0]
    b = tidy(re.sub(r'^[a-z]{2}:', '', b).replace('-', ' '))
    if b and b.lower() not in n.lower() and len(b) < 30: n = f'{b} {n}'
    # drop a trailing size the unit already shows ("Tata Salt 1kg")
    n = re.sub(r'\s*[-,(]?\s*\d+(\.\d+)?\s*(g|gm|gms|kg|ml|l|ltr)\)?$', '', n, flags=re.I).strip()
    return n[:110] if len(n) >= 3 else ''

rows, seen_code, seen_key = [], set(), set()
skip = collections.Counter()
items = [json.loads(l) for l in open(SRC)]
items.sort(key=lambda r: -(r.get('unique_scans_n') or 0))
for p in items:
    src = p.get('_src', 'off')
    code = re.sub(r'\D', '', str(p.get('code') or ''))
    if not (8 <= len(code) <= 14) or code in seen_code: skip['code'] += 1; continue
    if p.get('obsolete') in (True, 'on', 1, '1'): skip['obsolete'] += 1; continue
    ctry = p.get('countries') or p.get('countries_tags')
    if src == 'off' and isinstance(ctry, list) and not code.startswith('890') and len(ctry) > 2:
        skip['foreign'] += 1; continue  # sold mainly abroad, India tag is incidental
    c = classify(p, src)
    if c is False: skip['banned'] += 1; continue
    if not c: skip['nocat'] += 1; continue
    name = name_of(p)
    if not name: skip['name'] += 1; continue
    unit = unit_of(p.get('quantity'))
    img = p.get('image_front_url') or ''
    if not unit and not img: skip['nounit-noimg'] += 1; continue
    unit = unit or '1 pc'
    key = (c[0], name.lower(), unit)
    if key in seen_key: skip['dup'] += 1; continue
    seen_code.add(code); seen_key.add(key)
    rows.append({'c': c[0], 't': c[1], 'e': c[2], 'n': name, 'u': unit, 'b': code, 'i': img if img.startswith('https://images.open') else None, 's': src})
json.dump(rows, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(rows), dict(skip))
print(collections.Counter((r['c'], r['t']) for r in rows).most_common(60))
print(sum(1 for r in rows if r['i']), 'with photo')
