# Builds data/hadiths.json from the open hadith-api editions (github.com/fawazahmed0/hadith-api):
# English and Arabic text by collection and number. The Arabic is cut to start at the Prophet's words
# where a clear marker exists; nothing is typed by hand.
# Run: python scripts/build-hadiths.py <folder with eng-*.json and ara-*.json>
import json, re, sys, os
src = sys.argv[1]
PICKS = [
 ('bukhari',528,'prayer'),('muslim',1083,'prayer'),('bukhari',645,'prayer'),('muslim',1493,'prayer'),('bukhari',574,'jannah'),
 ('muslim',1688,'prayer'),('muslim',1521,'prayer'),('muslim',534,'prayer'),('bukhari',6464,'deeds'),('tirmidhi',1987,'deeds'),
 ('bukhari',6412,'test'),('bukhari',6416,'test'),('tirmidhi',2417,'fear'),('muslim',7417,'test'),('bukhari',657,'prayer'),
 ('muslim',1491,'prayer'),('bukhari',7498,'jannah'),('abudawud',4985,'prayer'),('tirmidhi',2621,'fear'),('bukhari',552,'fear'),
 ('muslim',578,'prayer'),('muslim',587,'prayer'),('muslim',4223,'deeds'),('tirmidhi',2002,'deeds'),('muslim',6690,'deeds'),
 ('muslim',550,'prayer'),('bukhari',659,'prayer'),('muslim',1436,'jannah'),('tirmidhi',413,'fear'),('bukhari',660,'jannah'),
]
NAMES = {'bukhari':('Sahih al-Bukhari','صحيح البخاري'),'muslim':('Sahih Muslim','صحيح مسلم'),'tirmidhi':("Jami' at-Tirmidhi",'جامع الترمذي'),
         'abudawud':('Sunan Abi Dawud','سنن أبي داود'),'nasai':("Sunan an-Nasa'i",'سنن النسائي'),'ibnmajah':('Sunan Ibn Majah','سنن ابن ماجه')}
D = '[\u064b-\u0652\u0670]*'   # optional Arabic vowel marks between letters
def loose(word): return D.join(word) + D
MARK = re.compile('(' + '|'.join(r'\s+'.join(loose(w) for w in p.split()) for p in [
  'قال لي رسول الله','قال لي النبي','سمع رسول الله','أخذ رسول الله','قال رسول الله','أن رسول الله','ان رسول الله','عن النبي','قال النبي','أن النبي','سمعت رسول الله','سمعت النبي','عن رسول الله']) + ')')
cache = {}
def ed(lang, c):
    k = f'{lang}-{c}'
    if k not in cache: cache[k] = {h['hadithnumber']: h for h in json.load(open(os.path.join(src, k + '.json'), encoding='utf8'))['hadiths']}
    return cache[k]
out = []
for c, n, theme in PICKS:
    en, ar = ed('eng', c)[n], ed('ara', c)[n]
    m = list(MARK.finditer(ar['text']))
    art = ar['text'][m[0].start():].strip() if m else ar['text'].strip()
    # drop the collector's notes that follow the closing quote (other chains, grading remarks)
    tail = re.search(r'"[\u200f\s]*\.[\u200f\s]*(?=' + '|'.join(loose(w) for w in ['وقال', 'قال وفي الباب', 'قال أبو عيسى', 'وفي الباب', 'قال عباس', 'قال محمود', 'يعني', 'فقال له رجل']) + ')', art)
    if tail: art = art[:tail.end()].strip()
    grades = sorted({g['grade'] for g in en['grades']})
    out.append({'ref': f'{NAMES[c][0]} {n}', 'refAr': f'{NAMES[c][1]} {n}', 'theme': theme, 'collection': c, 'number': n,
                'en': re.sub(r'\s+', ' ', en['text']).strip(), 'ar': art, 'arFull': ar['text'].strip(), 'grades': grades})
os.makedirs('data', exist_ok=True)
json.dump({'hadiths': out}, open('data/hadiths.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
for h in out: print(h['ref'], '|', len(h['en']), len(h['ar']), '|', h['ar'][:230].replace('\n', ' '), '\n   EN:', h['en'][:160])
