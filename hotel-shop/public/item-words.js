// Item names in Telugu, Tamil and Hindi, so guests see items in their language without the owner typing anything.
// 1) A built-in list of common shop and food words (below). A name made only of known words is translated word by word.
// 2) Anything the owner types in Admin > Products > Translations always wins over this list.
// 3) Words we do not know stay in English. Brand names are written in the local script.
(() => {
  const W = {
    // drinks
    "cola": ["కోలా", "கோலா", "कोला"], "pepsi": ["పెప్సీ", "பெப்சி", "पेप्सी"], "coca-cola": ["కోకా-కోలా", "கோகா-கோலா", "कोका-कोला"], "coke": ["కోక్", "கோக்", "कोक"],
    "sprite": ["స్ప్రైట్", "ஸ்பிரைட்", "स्प्राइट"], "fanta": ["ఫాంటా", "ஃபாண்டா", "फैंटा"], "thums up": ["థమ్స్ అప్", "தம்ஸ் அப்", "थम्स अप"], "limca": ["లిమ్కా", "லிம்கா", "लिम्का"],
    "maaza": ["మాజా", "மாசா", "माज़ा"], "frooti": ["ఫ్రూటీ", "ஃப்ரூட்டி", "फ्रूटी"], "slice": ["స్లైస్", "ஸ்லைஸ்", "स्लाइस"], "mirinda": ["మిరిండా", "மிரிண்டா", "मिरिंडा"], "7up": ["సెవెన్ అప్", "செவன் அப்", "सेवन अप"], "7 up": ["సెవెన్ అప్", "செவன் அப்", "सेवन अप"],
    "water": ["నీళ్లు", "தண்ணீர்", "पानी"], "mineral": ["మినరల్", "மினரல்", "मिनरल"], "soda": ["సోడా", "சோடா", "सोडा"], "juice": ["జ్యూస్", "ஜூஸ்", "जूस"], "cold": ["చల్లని", "குளிர்", "ठंडा"], "drink": ["డ్రింక్", "பானம்", "पेय"], "drinks": ["పానీయాలు", "பானங்கள்", "पेय"], "cool": ["చల్లని", "குளிர்", "ठंडा"],
    "tea": ["టీ", "தேநீர்", "चाय"], "coffee": ["కాఫీ", "காபி", "कॉफ़ी"], "milk": ["పాలు", "பால்", "दूध"], "lassi": ["లస్సీ", "லஸ்ஸி", "लस्सी"], "buttermilk": ["మజ్జిగ", "மோர்", "छाछ"], "lemon": ["నిమ్మ", "எலுமிச்சை", "नींबू"], "lime": ["నిమ్మ", "எலுமிச்சை", "नींबू"],
    "orange": ["నారింజ", "ஆரஞ்சு", "संतरा"], "mango": ["మామిడి", "மாம்பழம்", "आम"], "apple": ["ఆపిల్", "ஆப்பிள்", "सेब"], "banana": ["అరటి", "வாழைப்பழம்", "केला"], "grape": ["ద్రాక్ష", "திராட்சை", "अंगूर"], "pineapple": ["పైనాపిల్", "அன்னாசி", "अनानास"], "watermelon": ["పుచ్చకాయ", "தர்பூசணி", "तरबूज"],
    "coconut": ["కొబ్బరి", "தேங்காய்", "नारियल"], "energy": ["ఎనర్జీ", "எனர்ஜி", "एनर्जी"], "ice": ["ఐస్", "ஐஸ்", "आइस"], "cream": ["క్రీమ్", "கிரீம்", "क्रीम"], "shake": ["షేక్", "ஷேக்", "शेक"], "chocolate": ["చాక్లెట్", "சாக்லேட்", "चॉकलेट"], "vanilla": ["వెనిల్లా", "வெனிலா", "वनीला"], "strawberry": ["స్ట్రాబెర్రీ", "ஸ்ட்ராபெர்ரி", "स्ट्रॉबेरी"],
    // toiletries
    "toothpaste": ["టూత్‌పేస్ట్", "பற்பசை", "टूथपेस्ट"], "toothbrush": ["టూత్‌బ్రష్", "பல் துலக்கி", "टूथब्रश"], "soap": ["సబ్బు", "சோப்பு", "साबुन"], "shampoo": ["షాంపూ", "ஷாம்பு", "शैम्पू"], "comb": ["దువ్వెన", "சீப்பு", "कंघी"], "razor": ["రేజర్", "ரேசர்", "रेज़र"],
    "towel": ["టవల్", "துண்டு", "तौलिया"], "tissue": ["టిష్యూ", "டிஷ்யூ", "टिशू"], "sanitizer": ["శానిటైజర్", "சானிடைசர்", "सैनिटाइज़र"], "mouthwash": ["మౌత్‌వాష్", "மவுத்வாஷ்", "माउथवॉश"], "oil": ["నూనె", "எண்ணெய்", "तेल"], "lotion": ["లోషన్", "லோஷன்", "लोशन"], "powder": ["పౌడర్", "பவுடர்", "पाउडर"], "brush": ["బ్రష్", "பிரஷ்", "ब्रश"], "kit": ["కిట్", "கிட்", "किट"],
    // snacks and food
    "chips": ["చిప్స్", "சிப்ஸ்", "चिप्स"], "biscuit": ["బిస్కెట్", "பிஸ்கட்", "बिस्कुट"], "biscuits": ["బిస్కెట్లు", "பிஸ்கட்கள்", "बिस्कुट"], "cookies": ["కుకీలు", "குக்கீகள்", "कुकीज़"], "namkeen": ["నమ్కీన్", "நம்கீன்", "नमकीन"], "mixture": ["మిక్చర్", "மிக்ஸர்", "मिक्सचर"], "popcorn": ["పాప్‌కార్న్", "பாப்கார்ன்", "पॉपकॉर्न"],
    "nuts": ["గింజలు", "கொட்டைகள்", "मेवे"], "peanuts": ["వేరుశనగ", "வேர்க்கடலை", "मूंगफली"], "cashew": ["జీడిపప్పు", "முந்திரி", "काजू"], "almond": ["బాదం", "பாதாம்", "बादाम"], "bar": ["బార్", "பார்", "बार"], "candy": ["మిఠాయి", "மிட்டாய்", "कैंडी"], "gum": ["చూయింగ్ గమ్", "சூயிங் கம்", "च्युइंग गम"],
    "idli": ["ఇడ్లీ", "இட்லி", "इडली"], "dosa": ["దోశ", "தோசை", "डोसा"], "vada": ["వడ", "வடை", "वड़ा"], "upma": ["ఉప్మా", "உப்புமா", "उपमा"], "pongal": ["పొంగల్", "பொங்கல்", "पोंगल"], "poori": ["పూరీ", "பூரி", "पूरी"], "puri": ["పూరీ", "பூரி", "पूरी"], "chapati": ["చపాతీ", "சப்பாத்தி", "चपाती"], "roti": ["రోటీ", "ரொட்டி", "रोटी"],
    "paratha": ["పరాటా", "பரோட்டா", "पराठा"], "biryani": ["బిర్యానీ", "பிரியாணி", "बिरयानी"], "rice": ["అన్నం", "சாதம்", "चावल"], "fried": ["ఫ్రైడ్", "ஃபிரைடு", "फ्राइड"], "curd": ["పెరుగు", "தயிர்", "दही"], "sambar": ["సాంబార్", "சாம்பார்", "सांभर"], "chutney": ["చట్నీ", "சட்னி", "चटनी"],
    "sandwich": ["శాండ్‌విచ్", "சாண்ட்விச்", "सैंडविच"], "burger": ["బర్గర్", "பர்கர்", "बर्गर"], "pizza": ["పిజ్జా", "பீட்சா", "पिज़्ज़ा"], "noodles": ["నూడుల్స్", "நூடுல்ஸ்", "नूडल्स"], "maggi": ["మ్యాగీ", "மேகி", "मैगी"], "pasta": ["పాస్తా", "பாஸ்தா", "पास्ता"], "fries": ["ఫ్రైస్", "ஃப்ரைஸ்", "फ्राइज़"], "samosa": ["సమోసా", "சமோசா", "समोसा"],
    "omelette": ["ఆమ్లెట్", "ஆம்லெட்", "ऑमलेट"], "egg": ["గుడ్డు", "முட்டை", "अंडा"], "eggs": ["గుడ్లు", "முட்டைகள்", "अंडे"], "bread": ["బ్రెడ్", "ரொட்டி", "ब्रेड"], "butter": ["వెన్న", "வெண்ணெய்", "मक्खन"], "jam": ["జామ్", "ஜாம்", "जैम"], "cake": ["కేక్", "கேக்", "केक"], "ice-cream": ["ఐస్ క్రీమ్", "ஐஸ்கிரீம்", "आइसक्रीम"], "icecream": ["ఐస్ క్రీమ్", "ஐஸ்கிரீம்", "आइसक्रीम"],
    "veg": ["వెజ్", "வெஜ்", "वेज"], "non-veg": ["నాన్-వెజ్", "நான்-வெஜ்", "नॉन-वेज"], "chicken": ["చికెన్", "சிக்கன்", "चिकन"], "paneer": ["పనీర్", "பன்னீர்", "पनीर"], "masala": ["మసాలా", "மசாலா", "मसाला"], "spicy": ["కారం", "காரம்", "मसालेदार"], "sweet": ["స్వీట్", "இனிப்பு", "मीठा"], "salted": ["ఉప్పు", "உப்பு", "नमकीन"], "fresh": ["తాజా", "புதிய", "ताज़ा"],
    "breakfast": ["అల్పాహారం", "காலை உணவு", "नाश्ता"], "lunch": ["మధ్యాహ్న భోజనం", "மதிய உணவு", "दोपहर का भोजन"], "dinner": ["రాత్రి భోజనం", "இரவு உணவு", "रात का खाना"], "snacks": ["స్నాక్స్", "சிற்றுண்டி", "नाश्ता"], "combo": ["కాంబో", "காம்போ", "कॉम्बो"], "meal": ["భోజనం", "உணவு", "भोजन"], "plate": ["ప్లేట్", "தட்டு", "प्लेट"], "special": ["స్పెషల్", "ஸ்பெஷல்", "स्पेशल"],
    "toiletries": ["టాయిలెట్ సామాగ్రి", "கழிவறை பொருட்கள்", "प्रसाधन सामग्री"], "essentials": ["అవసరాలు", "அத்தியாவசியங்கள்", "ज़रूरी सामान"], "others": ["ఇతరాలు", "மற்றவை", "अन्य"], "other": ["ఇతర", "மற்ற", "अन्य"],
    "small": ["చిన్న", "சிறிய", "छोटा"], "medium": ["మధ్యస్థ", "நடுத்தர", "मध्यम"], "large": ["పెద్ద", "பெரிய", "बड़ा"], "big": ["పెద్ద", "பெரிய", "बड़ा"], "family": ["ఫ్యామిలీ", "ஃபேமிலி", "फैमिली"], "pack": ["ప్యాక్", "பேக்", "पैक"], "bottle": ["బాటిల్", "பாட்டில்", "बोतल"], "can": ["క్యాన్", "கேன்", "कैन"], "zero": ["జీరో", "ஜீரோ", "ज़ीरो"], "diet": ["డైట్", "டயட்", "डाइट"], "sugar": ["చక్కెర", "சர்க்கரை", "चीनी"], "free": ["ఫ్రీ", "ஃப்ரீ", "फ्री"], "hot": ["వేడి", "சூடான", "गरम"],
    "and": ["మరియు", "மற்றும்", "और"], "with": ["తో", "உடன்", "के साथ"], "of": ["", "", ""]
  };
  const UNITS = [[/^(\d+(?:\.\d+)?)\s?ml$/i, ["$1 మి.లీ", "$1 மி.லி", "$1 मि.ली."]], [/^(\d+(?:\.\d+)?)\s?(?:l|ltr|litre|liter)s?$/i, ["$1 లీటర్", "$1 லிட்டர்", "$1 लीटर"]], [/^(\d+(?:\.\d+)?)\s?g(?:m|ms|rams?)?$/i, ["$1 గ్రా", "$1 கி", "$1 ग्राम"]], [/^(\d+(?:\.\d+)?)\s?kg$/i, ["$1 కిలో", "$1 கிலோ", "$1 किलो"]], [/^pack of (\d+)$/i, ["$1 ప్యాక్", "$1 பேக்", "$1 का पैक"]], [/^(\d+)\s?(?:pcs?|pieces?|nos?)$/i, ["$1 ముక్కలు", "$1 துண்டுகள்", "$1 पीस"]]];
  const IDX = { te: 0, ta: 1, hi: 2 };

  // word by word: every word must be known, otherwise we leave the name alone (no half-translated names)
  function guess(name) {
    const key = String(name || "").trim().toLowerCase(); if (!key) return null;
    if (W[key]) return W[key].slice();
    const words = key.replace(/(\d)\s+(ml|ltr|litres?|liters?|l|gms?|grams?|g|kg)\b/g, "$1$2").split(/[\s/,&+]+/).filter(Boolean); if (!words.length) return null;
    const out = [[], [], []];
    for (const w of words) {
      const hit = W[w] || W[w.replace(/s$/, "")] || W[w.replace(/'s$/, "")];
      if (hit) { for (let i = 0; i < 3; i++) if (hit[i]) out[i].push(hit[i]); continue; }
      let u = null;
      for (const [re, arr] of UNITS) if (re.test(w)) { u = arr.map(s => w.replace(re, s)); break; }
      if (!u) return null;
      for (let i = 0; i < 3; i++) out[i].push(u[i]);
    }
    return out.map(a => a.join(" "));
  }
  function unit(s) {
    const t = String(s || "").trim(); for (const [re, arr] of UNITS) if (re.test(t)) return arr.map(x => t.replace(re, x)); return null;
  }

  // the owner's own words win over the built-in list
  function add(en, arr, own) {
    const D = window.I18N_WORDS = window.I18N_WORDS || {};
    const k = String(en || "").trim(); if (!k || !arr || !(arr[0] || arr[1] || arr[2])) return;
    const ex = D[k];
    if (ex && !own && (!ex.__item || ex.__own)) return;                 // never replace the page's own words with a guess
    const v = [arr[0] || (ex && ex[0]) || k, arr[1] || (ex && ex[1]) || k, arr[2] || (ex && ex[2]) || k]; v.__item = true; v.__own = !!own; D[k] = v;
  }
  function tl(row, l) { const t = row && row.i18n && row.i18n[l]; return t && typeof t === "object" ? t : {}; }
  function register(products, cats) {
    for (const p of products || []) {
      const g = guess(p.name) || [], u = unit(p.unit) || [];
      const own = ["te", "ta", "hi"].map(l => tl(p, l));
      const hasOwn = own.some(o => o.name);
      add(p.name, own.map((o, i) => o.name || g[i] || ""), hasOwn);
      if (p.description) add(p.description, own.map(o => o.desc || ""), true);
      if (p.unit && u.length) add(p.unit, u, false);
    }
    for (const c of cats || []) {
      const own = ["te", "ta", "hi"].map(l => tl(c, l)), g = guess(c.name) || [];
      add(c.name, own.map((o, i) => o.name || g[i] || ""), own.some(o => o.name));
    }
    if (window.T && window.T.refresh) window.T.refresh();
  }
  function fromCache() {
    try { const c = JSON.parse(localStorage.getItem("menuCache1") || "null"); if (c) register(c.p, c.c); } catch (e) {}
  }
  window.I18N_ITEMS = { guess, unit, register, fromCache, IDX };
})();
