/* Jeux hors-ligne : tout tourne dans le téléphone, sans la maison. Les listes viennent de hors-data.js. */
(() => {
  const HD = window.HD, $ = (s) => document.querySelector(s), V = $("#v");
  const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1)), pick = (a) => a[ri(0, a.length - 1)];
  const shuf = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = ri(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const sample = (a, k) => shuf(a).slice(0, k);
  const H = (t) => String(t).replace(/[&<>"]/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  const norm = (t) => String(t || "").toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  const fmt = (x) => Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100).replace(".", ",");
  const euros = (c) => c % 100 ? Math.floor(c / 100) + "," + String(c % 100).padStart(2, "0") + " €" : (c / 100) + " €";
  const parle = (t) => String(t || "").replace(/___/g, " blanc ").replace(/×/g, " fois ").replace(/÷/g, " divisé par ").replace(/−/g, " moins ").replace(/\+/g, " plus ").replace(/=/g, " égale ").replace(/\?/g, "");
  const ST = (() => { try { return JSON.parse(localStorage.getItem("kf_hors") || "{}"); } catch (e) { return {}; } })();
  ST.niv = ST.niv || {}; ST.last = ST.last || {};
  const save = () => { try { localStorage.setItem("kf_hors", JSON.stringify(ST)); } catch (e) {} };
  const say = (t) => {
    const ss = window.speechSynthesis; if (!ss || !window.SpeechSynthesisUtterance) return alert("Ce téléphone ne sait pas lire à voix haute.");
    try { ss.resume(); if (ss.speaking || ss.pending) ss.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = "fr-FR"; u.rate = .9; u.volume = 1; const vs = ss.getVoices(), v = vs.find((x) => /^fr[-_]FR/i.test(x.lang)) || vs.find((x) => /^fr/i.test(x.lang)); if (v) u.voice = v;
      let ok = false; u.onstart = () => { ok = true; }; u.onerror = () => alert("Impossible de lire à voix haute."); ss.speak(u);
      setTimeout(() => { if (!ok && !ss.speaking) alert("🔇 Pas de son ? Vérifie que le téléphone n'est pas en mode silencieux et que le volume est monté."); }, 2200); } catch (e) { alert("Impossible de lire à voix haute."); } };
  const horloge = (h, m) => { const c = 100; let s = '<svg viewBox="0 0 200 200" width="230" height="230" style="display:block;margin:8px auto;filter:drop-shadow(0 6px 14px rgba(0,0,0,.4))"><circle cx="100" cy="100" r="96" fill="#fff" stroke="#ffd43b" stroke-width="6"/>';
    for (let i = 0; i < 60; i++) { const a = i * Math.PI / 30, l = i % 5 ? 4 : 10; s += `<line x1="${c + Math.sin(a) * 93}" y1="${c - Math.cos(a) * 93}" x2="${c + Math.sin(a) * (93 - l)}" y2="${c - Math.cos(a) * (93 - l)}" stroke="#17123a" stroke-width="${i % 5 ? 1 : 3}"/>`; }
    for (let i = 1; i <= 12; i++) { const a = i * Math.PI / 6; s += `<text x="${c + Math.sin(a) * 72}" y="${c - Math.cos(a) * 72 + 8}" text-anchor="middle" font-size="22" font-weight="800" font-family="-apple-system,system-ui,sans-serif" fill="#17123a">${i}</text>`; }
    const ah = ((h % 12) + m / 60) * Math.PI / 6, am = m * Math.PI / 30;
    return s + `<line x1="${c}" y1="${c}" x2="${c + Math.sin(ah) * 48}" y2="${c - Math.cos(ah) * 48}" stroke="#17123a" stroke-width="9" stroke-linecap="round"/><line x1="${c}" y1="${c}" x2="${c + Math.sin(am) * 72}" y2="${c - Math.cos(am) * 72}" stroke="#d6409f" stroke-width="5" stroke-linecap="round"/><circle cx="${c}" cy="${c}" r="7" fill="#17123a"/></svg>`; };
  const btn = (t, a, d, c) => `<button class="b ${c || ""}" data-a="${a}"${d != null ? ` data-d="${H(d)}"` : ""}>${t}</button>`;

  /* ---------- Apprendre : fabrique de questions (copie de appren.py) ---------- */
  const mkq = (q, bonne, faux, g, pa) => { const ch = shuf([bonne, ...faux.filter((f) => f !== bonne)].filter((v, i, a) => a.indexOf(v) === i)); return {q, g: g || "", ch, bonne: ch.indexOf(bonne), rep: bonne, parle: pa || null}; };
  const numq = (q, b, g, mini, ec, pa) => {
    ec = ec || [1, 2, 3, 5, 10]; mini = mini == null ? 0 : mini; const c = new Set([b]); let t = 0;
    while (c.size < 4 && t < 60) { t++; let v = b + pick(ec) * pick([-1, 1]); if (!Number.isInteger(b)) v = Math.round(v * 100) / 100; if (v >= mini) c.add(v); }
    const ch = shuf([...c]); return {q, g: g || "", ch: ch.map(fmt), bonne: ch.indexOf(b), rep: fmt(b), parle: pa || null};
  };
  const liste = (kind, n) => {
    const L = HD.LISTES[kind]; let p = L.filter((x) => x[0] >= n - 1 && x[0] <= n);
    if (p.length < 6) p = p.concat(L.filter((x) => x[0] === n + 1)); if (p.length < 4) p = L; return p;
  };
  const gen = (kind, n, vus) => {
    let q;
    for (let i = 0; i < 40; i++) { q = gen1(kind, n); const k = kind + "|" + q.q + "|" + q.g + "|" + q.rep; if (!vus.includes(k)) { vus.push(k); return q; } }
    return q;
  };
  const LET = () => String.fromCharCode(ri(65, 90));
  function gen1(kind, n) {
    if (HD.LISTES[kind]) { const [, q, b, f] = pick(liste(kind, n)); return mkq(((HD.CHAMP[kind] || "") + " " + q).trim(), b, f); }
    const EMO = HD.EMO;
    if (kind === "lettres") {
      const [e, mot] = pick(EMO), m = norm(mot), t = Math.random();
      const lettres = (b) => { const s = new Set(); while (s.size < 3) { const l = LET(); if (l !== b) s.add(l); } return [...s]; };
      if (n === 0 || (n === 1 && t < .5)) { const b = m[0].toUpperCase(); return mkq("Par quelle lettre commence ce mot ?", b, lettres(b), e, "Par quelle lettre commence le mot " + mot + " ?"); }
      if (n === 1) { const b = m[m.length - 1].toUpperCase(); return mkq("Par quelle lettre finit ce mot ?", b, lettres(b), e, "Par quelle lettre finit le mot " + mot + " ?"); }
      return numq("Combien de lettres a le mot « " + mot + " » ?", m.length, e, 2, [1, 2]);
    }
    if (kind === "ecris") {
      const mots = EMO.filter((x) => norm(x[1]).length <= (n === 0 ? 5 : n === 1 ? 7 : 20)), [e, mot] = pick(mots);
      return {q: "Écris le mot", g: e, ch: null, rep: mot, ok: [norm(mot)], parle: "Écris le mot de ce dessin.", aide: "Il commence par " + mot[0].toUpperCase() + " et a " + norm(mot).length + " lettres."};
    }
    if (kind === "compte") {
      const e = pick(["🍎", "⭐", "🐟", "🎈", "🌸", "🐞", "🍪", "🚗"]);
      if (n === 0) { const k = ri(1, 10); return numq("Combien y en a-t-il ?", k, Array(k).fill(e).join(" "), 0, [1, 2]); }
      if (n === 1) { const k = ri(8, 20); return numq("Combien y en a-t-il ?", k, Array(k).fill(e).join(" "), 0, [1, 2, 3]); }
      const a = ri(2, 3 + n), b = ri(2, 5); return numq("Il y a " + a + " groupes de " + b + ". Combien en tout ?", a * b, Array(a).fill(Array(b).fill(e).join(" ")).join("  |  "), 0, [1, 2, 3, 5]);
    }
    if (kind === "calcul") return calcul(n);
    if (kind === "tables") return tables(n);
    if (kind === "comparer") return comparer(n);
    if (kind === "fractions") return fractions(n);
    if (kind === "heure") return heure(n);
    if (kind === "monnaie") return monnaie(n);
    if (kind === "suites") return suites(n);
    if (kind === "anglais") {
      const A2 = HD.ANG2;
      if (n >= 3 && Math.random() < .5) { const [fr, en] = pick(A2); return mkq("Que veut dire « " + en + " » ?", fr, sample(A2, 5).map((x) => x[0]).filter((x) => x !== fr).slice(0, 3), "", "Que veut dire " + en + " ?"); }
      if (n >= 1 && Math.random() < .4) { const [fr, en] = pick(A2); return mkq("Comment dit-on « " + fr + " » en anglais ?", en, sample(A2, 5).map((x) => x[1]).filter((x) => x !== en).slice(0, 3)); }
      const [e, fr, en] = pick(EMO); return mkq("Comment dit-on ça en anglais ?", en, sample(EMO, 6).map((x) => x[2]).filter((x) => x !== en).slice(0, 3), e, "Comment dit-on " + fr + " en anglais ?");
    }
    throw new Error(kind);
  }
  function calcul(n) {
    n = Math.min(n, 5); const t = Math.random(), op = (a, b, s, w) => [a + " " + s + " " + b + " = ?", a + " " + w + " " + b];
    const add = (a, b, ec) => numq("", a + b, a + " + " + b + " = ?", 0, ec, a + " plus " + b), sub = (a, b, ec) => numq("", a - b, a + " − " + b + " = ?", 0, ec, a + " moins " + b);
    const mul = (a, b, ec) => numq("", a * b, a + " × " + b + " = ?", 0, ec, a + " fois " + b);
    if (n === 0) { if (t < .6) { const a = ri(1, 9); return add(a, ri(1, 10 - a), [1, 2]); } const a = ri(2, 10); return sub(a, ri(1, a - 1), [1, 2]); }
    if (n === 1) { if (t < .4) { const a = ri(5, 15); return add(a, ri(2, a < 18 ? 20 - a : 2), [1, 2, 10]); } if (t < .8) { const a = ri(8, 20); return sub(a, ri(2, a - 1), [1, 2, 10]); } return mul(pick([2, 5, 10]), ri(2, 6), [1, 2, 5, 10]); }
    if (n === 2) { if (t < .4) return add(ri(20, 400), ri(20, 400), [1, 10, 100]); if (t < .7) { const a = ri(100, 600); return sub(a, ri(11, a - 1), [1, 10, 100]); } return mul(ri(2, 9), ri(2, 9), [1, 2, 5, 10]); }
    if (n === 3) {
      if (t < .3) return add(ri(1000, 5000), ri(100, 4000), [10, 100, 1000]); if (t < .7) return mul(ri(11, 40), ri(2, 9), [1, 10, 20, 2]);
      const b = ri(2, 9), c = ri(2, 12); return numq("", c, (b * c) + " ÷ " + b + " = ?", 0, [1, 2, 3], (b * c) + " divisé par " + b);
    }
    if (n === 4) {
      if (t < .3) return mul(ri(11, 99), ri(3, 9), [1, 10, 20, 2]);
      if (t < .5) { const b = ri(3, 9), c = ri(12, 99); return numq("", c, (b * c) + " ÷ " + b + " = ?", 0, [1, 2, 10], (b * c) + " divisé par " + b); }
      if (t < .8) return mul(ri(11, 25), ri(11, 15), [10, 20, 1, 11]);
      const a = ri(11, 99) / 10, b = ri(11, 99) / 10; return numq("", Math.round((a + b) * 10) / 10, fmt(a) + " + " + fmt(b) + " = ?", 0, [.1, .2, 1, .5]);
    }
    if (t < .25) { const a = ri(-12, 12), b = ri(-12, 12); return numq("", a + b, "(" + a + ") + (" + b + ") = ?", -99, [1, 2, 3, 10]); }
    if (t < .5) { const a = ri(2, 9), b = ri(2, 9), c = ri(2, 9); return numq("Attention aux priorités !", a + b * c, a + " + " + b + " × " + c + " = ?", 0, [1, b, c, 10]); }
    if (t < .7) { const a = ri(2, 12); return numq("Racine carrée", a, "√" + (a * a) + " = ?", 0, [1, 2, 3]); }
    if (t < .85) { const a = ri(2, 5), b = ri(2, 4); return numq("Puissance", Math.pow(a, b), a + "^" + b + " = ?", 0, [1, 2, 10, a]); }
    return mul(ri(12, 19), ri(12, 19), [10, 20, 1, 12]);
  }
  function tables(n) {
    n = Math.min(n, 5); let a, b;
    if (n === 0) { if (Math.random() < .5) { const x = ri(1, 10); return numq("Le double de " + x + " ?", 2 * x, "", 0, [1, 2, 3], "Le double de " + x + " ?"); } const x = ri(1, 6) * 2; return numq("La moitié de " + x + " ?", x / 2, "", 0, [1, 2], "La moitié de " + x + " ?"); }
    if (n === 1) { a = pick([2, 3, 4, 5, 10]); b = ri(1, 10); }
    else if (n === 2) { a = ri(2, 9); b = ri(1, 10); }
    else if (n === 3) { a = ri(2, 10); b = ri(2, 10); if (Math.random() < .35) return numq("", b, (a * b) + " ÷ " + a + " = ?", 0, [1, 2, 3], (a * b) + " divisé par " + a); }
    else if (n === 4) { a = ri(2, 12); b = ri(2, 12); if (Math.random() < .3) return numq("Trouve le nombre qui manque", b, a + " × ? = " + (a * b), 0, [1, 2, 3]); }
    else { a = ri(11, 15); b = ri(6, 15); if (Math.random() < .3) a = b = ri(11, 16); }
    if (Math.random() < .5) [a, b] = [b, a];
    return numq("", a * b, a + " × " + b + " = ?", 0, [a, b, 1, 2, 10], a + " fois " + b);
  }
  function comparer(n) {
    n = Math.min(n, 5); const mx = [20, 100, 1000, 10000, 10000, 100][n], t = Math.random();
    const duo = (a, b, plus, g) => mkq(plus ? "Quel nombre est le plus grand ?" : "Quel nombre est le plus petit ?", String(plus ? Math.max(a, b) : Math.min(a, b)), [String(plus ? Math.min(a, b) : Math.max(a, b))], g || (a + "   ou   " + b));
    if (n === 5 && t < .7) { let a = ri(-30, 9), b = ri(-30, 9); if (a === b) b++; return duo(a, b, Math.random() < .5); }
    if (n === 4 && t < .5) { const fr = [["1/2", .5], ["1/4", .25], ["3/4", .75], ["1/3", 1 / 3], ["2/3", 2 / 3], ["1/5", .2], ["1/10", .1]], [x, y] = sample(fr, 2); return mkq("Quelle fraction est la plus grande ?", x[1] > y[1] ? x[0] : y[0], [x[1] > y[1] ? y[0] : x[0]], x[0] + "   ou   " + y[0]); }
    if (n >= 3 && t < .4) { const a = ri(11, mx - 1), u = n === 3 ? 10 : 100, r = a % u === u / 2 ? (Math.floor(a / u) + 1) * u : Math.round(a / u) * u; return numq("Arrondis à la " + (u === 10 ? "dizaine" : "centaine") + " la plus proche : " + a, r, "", 0, [u, 2 * u, 1]); }
    if (n >= 3 && t < .6) { let a = ri(11, 99) / 10, b = ri(11, 99) / 10; if (a === b) b += .1; return mkq("Quel nombre est le plus grand ?", fmt(Math.max(a, b)), [fmt(Math.min(a, b))], fmt(a) + "   ou   " + fmt(b)); }
    if (t < .5) { let a = ri(1, mx - 1), b = ri(1, mx - 1); if (a === b) b = a + 1; return duo(a, b, Math.random() < .5); }
    const a = ri(2, mx - 2);
    return Math.random() < .5 ? numq("Quel nombre vient juste après " + a + " ?", a + 1, "", 0, [1, 2, 10], "Quel nombre vient juste après " + a + " ?") : numq("Quel nombre vient juste avant " + a + " ?", a - 1, "", 0, [1, 2, 10], "Quel nombre vient juste avant " + a + " ?");
  }
  function fractions(n) {
    n = Math.min(n, 5);
    if (n <= 1) { const a = ri(1, 8) * 2; return numq("La moitié de " + a + " ?", a / 2, "", 0, [1, 2], "La moitié de " + a + " ?"); }
    if (n === 2) {
      const t = pick(["moitié", "double", "triple", "quart"]);
      if (t === "quart") { const a = ri(1, 10) * 4; return numq("Le quart de " + a + " ?", a / 4, "", 0, [1, 2, 3], "Le quart de " + a + " ?"); }
      const a = ri(2, 12) * 2; return numq(t === "moitié" ? "La moitié de " + a + " ?" : "Le " + t + " de " + a + " ?", {moitié: a / 2, double: a * 2, triple: a * 3}[t], "", 0, [1, 2, 3, 4]);
    }
    if (n === 3) { const d = pick([2, 4, 10, 5]), k = ri(1, d - 1), a = d * ri(2, 10); return numq(k + "/" + d + " de " + a + " ?", a / d * k, "", 0, [1, 2, 3, 5], k + " sur " + d + " de " + a); }
    if (n === 4) { const p = pick([10, 25, 50, 75]), a = pick([20, 40, 60, 80, 100, 200]); return numq(p + " % de " + a + " ?", a * p / 100, "", 0, [1, 2, 5, 10], p + " pour cent de " + a); }
    const t = Math.random();
    if (t < .5) { const p = pick([5, 15, 20, 30, 60]), a = pick([40, 60, 80, 120, 200, 300]); return numq(p + " % de " + a + " ?", a * p / 100, "", 0, [1, 2, 5, 10, 15], p + " pour cent de " + a); }
    if (t < .8) {
      const d = pick([3, 4, 5, 6, 8]); let a = d > 3 ? ri(1, d - 2) : 1, b = ri(1, 2), s = a + b; if (s >= d) { a = 1; b = 1; s = 2; }
      return mkq("Calcule : " + a + "/" + d + " + " + b + "/" + d, s + "/" + d, [s + "/" + (2 * d), (s + 1) + "/" + d, Math.max(1, s - 1) + "/" + d]);
    }
    const k = pick([2, 3, 4]), [a, b] = pick([[1, 2], [1, 3], [2, 3], [3, 4]]);
    return mkq("Simplifie " + (a * k) + "/" + (b * k), a + "/" + b, [(a + 1) + "/" + b, a + "/" + (b + 1), (a * k) + "/" + (b * k)]);
  }
  const HEURE = ["🕛", "🕐", "🕑", "🕒", "🕓", "🕔", "🕕", "🕖", "🕗", "🕘", "🕙", "🕚"], DEMIE = ["🕧", "🕜", "🕝", "🕞", "🕟", "🕠", "🕡", "🕢", "🕣", "🕤", "🕥", "🕦"];
  function heure(n) {
    n = Math.min(n, 5); const autres = (h, k) => sample([...Array(12).keys()].map((x) => x + 1).filter((y) => y !== h), k);
    if (n === 0) { const h = ri(1, 12), r = mkq("Quelle heure est-il ?", h + " h", autres(h, 3).map((x) => x + " h"), "", "Quelle heure est-il ?"); r.clock = [h, 0]; return r; }
    if (n === 1) {
      const h = ri(1, 12);
      if (Math.random() < .5) { const r = mkq("Quelle heure est-il ?", h + " h", autres(h, 2).map((x) => x + " h").concat([h + " h 30"]), "", "Quelle heure est-il ?"); r.clock = [h, 0]; return r; }
      const r = mkq("Quelle heure est-il ?", h + " h 30", [h + " h", (h % 12 + 1) + " h 30", (h % 12 + 1) + " h"], "", "Quelle heure est-il ?"); r.clock = [h, 30]; return r;
    }
    if (n === 2) { const h = ri(1, 11), m = pick([15, 30, 45]), mm = {15: "et quart", 30: "et demie", 45: "moins le quart"}; return mkq("Il est " + h + " h " + m + ". On dit aussi : " + (m === 45 ? h + 1 : h) + " heures…", mm[m], Object.keys(mm).filter((k) => +k !== m).map((k) => mm[k]).concat(["pile"])); }
    if (n === 3) { const h = ri(13, 23); return Math.random() < .5 ? numq(h + " h, c'est quelle heure de l'après-midi ou du soir ?", h - 12, "", 1, [1, 2, 3]) : numq("Il est " + (h - 12) + " h du soir. Quelle heure en format 24 h ?", h, "", 13, [1, 2, 3]); }
    if (n === 4) { const h = ri(1, 3), m = pick([0, 15, 30, 45]); return numq("Combien de minutes dans " + h + " h" + (m ? " " + m : "") + " ?", h * 60 + m, "", 0, [10, 15, 30, 60]); }
    const h1 = ri(7, 12), m1 = pick([0, 15, 30, 45]), d = pick([30, 45, 60, 75, 90, 120]), t2 = h1 * 60 + m1 + d, p2 = (x) => String(x).padStart(2, "0");
    return numq("Départ à " + h1 + " h " + p2(m1) + ", arrivée à " + Math.floor(t2 / 60) + " h " + p2(t2 % 60) + ". Combien de minutes ?", d, "", 0, [15, 30, 10, 45]);
  }
  function monnaie(n) {
    n = Math.min(n, 5); const mq = (q, t, g, ds) => mkq(q, euros(t), ds.map((d) => t + d).filter((x) => x > 0).map(euros), g);
    if (n === 0) { const l = Array.from({length: ri(2, 3)}, () => pick([1, 2, 5, 10])); return numq("Combien d'euros en tout ?", l.reduce((a, b) => a + b), l.map((x) => x + " €").join("  +  "), 0, [1, 2, 5]); }
    if (n === 1) { const l = Array.from({length: ri(2, 4)}, () => pick([100, 50, 20, 10])), t = l.reduce((a, b) => a + b); return mq("Combien en tout ?", t, l.map(euros).join("  +  "), sample([10, -10, 20, 50, -50, 100], 3)); }
    if (n === 2) { const prix = pick([150, 250, 350, 450, 650, 750, 850]), paye = prix < 500 ? pick([500, 1000]) : 1000, r = paye - prix; return mq("Tu paies " + euros(paye) + ". L'objet coûte " + euros(prix) + ". On te rend ?", r, "", sample([50, -50, 100, 10, -10], 3)); }
    if (n === 3) { const prix = pick([150, 250, 350, 450]), k = ri(2, 4); return mq(k + " objets à " + euros(prix) + " chacun. Prix total ?", prix * k, "", sample([50, -50, 100, 150, -100], 3)); }
    const prix = pick([1200, 2000, 3000, 4000, 5000]), r = pick([10, 20, 25, 50]), t = prix * (100 - r) / 100;
    return mkq("Un article coûte " + euros(prix) + ". Il y a " + r + " % de réduction. Nouveau prix ?", euros(t), [euros(prix - r * 100), euros(prix * (100 + r) / 100), euros(t + 100)]);
  }
  function suites(n) {
    n = Math.min(n, 5); let s, nx;
    if (n === 0) { const st = pick([1, 2, 10]), a = ri(0, 5) * (st !== 10 ? st : 1); s = [0, 1, 2, 3].map((i) => a + st * i); nx = a + st * 4; }
    else if (n === 1) { const st = pick([2, 3, 5, 10]), a = ri(0, 10); s = [0, 1, 2, 3].map((i) => a + st * i); nx = a + st * 4; }
    else if (n === 2) { const st = pick([3, 4, 6, 7, 9]), a = ri(st * 4 + 2, st * 4 + 40); s = [0, 1, 2, 3].map((i) => a - st * i); nx = a - st * 4; }
    else if (n === 3) { const a = ri(1, 5); s = [0, 1, 2, 3].map((i) => a * Math.pow(2, i)); nx = a * 16; }
    else if (n === 4) { if (Math.random() < .5) { s = [4, 9, 16, 25]; nx = 36; } else { s = [1, 1, 2, 3, 5]; nx = 8; } }
    else { const t = pick(["tri", "pow3", "alt"]); if (t === "tri") { s = [1, 3, 6, 10, 15]; nx = 21; } else if (t === "pow3") { s = [1, 3, 9, 27]; nx = 81; } else { const a = ri(2, 6); s = [a, a * 2, a * 2 + 3, a * 4 + 6]; nx = a * 4 + 9; } }
    return numq("Quel nombre continue la suite ?", nx, s.join("  ·  ") + "  ·  ?", 0, [1, 2, 3, 5, 10]);
  }

  /* ---------- écrans ---------- */
  let G = null;   // jeu en cours : {act(a,d), draw()}
  const titre = (t, back) => { $("#ti").textContent = t; const b = $("#bk"); b.hidden = !back; b.onclick = back || null; };
  const GROUPES = [["🎓 Apprendre", "app"], ["🧩 Seul", "solo"], ["👫 À deux sur le même téléphone", "duo"]];
  const JEUX = [];
  const EM = {lettres: "🔠", ecris: "✍️", compte: "🍎", calcul: "➕", tables: "✖️", comparer: "🔢", fractions: "🍕", heure: "🕒", monnaie: "💶", suites: "🧠", orthographe: "✏️", conjugaison: "📝", geographie: "🌍", animaux: "🦊", sciences: "🔬", histoire: "🏛️", anglais: "🇬🇧"};
  Object.keys(HD.TITRES).forEach((k) => JEUX.push({id: k, nom: HD.TITRES[k], e: EM[k], g: "app", start: () => appren(k)}));
  JEUX.push({id: "sudoku", nom: "Sudoku", e: "🔢", g: "solo", start: sudokuMenu}, {id: "motsmeles", nom: "Mots mêlés", e: "🔎", g: "solo", start: motsMenu},
    {id: "pendu", nom: "Le Pendu", e: "🪢", g: "solo", start: pendu}, {id: "motus", nom: "Motus", e: "🔤", g: "solo", start: motus},
    {id: "memory", nom: "Mémory", e: "🧩", g: "solo", start: memoryMenu}, {id: "mastermind", nom: "Code secret", e: "🕵️", g: "solo", start: mmMenu},
    {id: "morpion", nom: "Morpion", e: "⭕", g: "duo", start: morpion}, {id: "p4", nom: "Puissance 4", e: "🔴", g: "duo", start: puissance});

  function menu() {
    G = null; titre("📴 Jeux hors-ligne");
    V.innerHTML = `<div class="c"><h1>🎮 Sans la maison</h1><div class="tx">Ces jeux marchent même sans connexion. Tout reste dans ton téléphone.</div></div>` +
      GROUPES.map(([nom, g]) => `<h2>${nom}</h2><div class="tl">${JEUX.filter((j) => j.g === g).map((j) => `<button class="t" data-a="jeu" data-d="${j.id}"><i>${j.e}</i>${H(j.nom)}${ST.last[j.id] ? `<small>Dernier : ${H(ST.last[j.id])}</small>` : ""}</button>`).join("")}</div>`).join("");
  }
  V.onclick = (e) => { const b = e.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a, d = b.dataset.d; if (a === "jeu") return JEUX.find((j) => j.id === d).start(); if (a === "menu") return menu(); if (G) G.act(a, d, b); };

  /* ---------- Apprendre ---------- */
  function appren(kind) {
    const nom = HD.TITRES[kind]; let n = ST.niv[kind], nb = 10;
    const choix = () => { G = {act: (a, d) => { if (a === "niv") { n = +d; ST.niv[kind] = n; save(); jouer(); } if (a === "nb") { nb = +d; choix(); } }};
      titre(nom, menu); V.innerHTML = `<div class="c"><h1>${EM[kind]} ${H(nom)}</h1><div class="tx">Choisis ton niveau</div></div><div class="bt" style="grid-template-columns:1fr 1fr">${HD.NIVEAUX.map((x, i) => btn(x, "niv", i, i === n ? "p" : "")).join("")}</div>
        <div class="tx">Nombre de questions</div><div class="bt" style="grid-template-columns:repeat(3,1fr)">${[5, 10, 15].map((x) => btn(x, "nb", x, x === nb ? "p" : "s")).join("")}</div>`; };
    const jouer = () => {
      const S = {i: 0, ok: 0, q: null, etat: "q", vus: [], fb: "", bien: false};
      const suiv = () => { if (S.i >= nb) { S.etat = "fin"; ST.last[kind] = S.ok + "/" + nb + " (" + HD.NIVEAUX[n] + ")"; save(); } else { S.q = gen(kind, n, S.vus); S.etat = "q"; } draw(); };
      const draw = () => {
        titre(nom, menu); const q = S.q;
        const ent = `<div class="tx">${HD.NIVEAUX[n]} · Question ${Math.min(S.i + (S.etat === "q" ? 1 : 0), nb)} sur ${nb} · ${S.ok} ⭐</div><div class="pg"><i style="width:${S.i / nb * 100}%"></i></div>`;
        if (S.etat === "fin") { const m = S.ok === nb ? "Parfait ! Tu es un champion 🏆" : S.ok >= nb * .7 ? "Très bien !" : S.ok >= nb * .4 ? "Bien joué, continue !" : "Tu progresses, rejoue pour t'entraîner !"; V.innerHTML = `<div class="g">🏆</div><div class="c"><h1>${S.ok} sur ${nb}</h1><div class="tx">${m}</div></div><div class="bt">${btn("🔁 Rejouer", "re", null, "p")}${btn("Autres jeux", "menu", null, "s")}</div>`; return; }
        if (S.etat === "fb") { V.innerHTML = ent + `<div class="g big">${S.bien ? "✅" : "💪"}</div><div class="c"><h1>${H(S.fb)}</h1></div><div class="bt">${btn(S.i < nb ? "Suivant ➜" : "Voir mon score ➜", "suiv", null, "p")}</div>`; return; }
        V.innerHTML = ent + (q.clock ? horloge(q.clock[0], q.clock[1]) : "") + (q.g ? `<div class="g">${H(q.g)}</div>` : "") + (q.q ? `<div class="c"><h1>${H(q.q)}</h1></div>` : "") + `<div class="bt">${btn("🔊 Écouter la question", "lire", null, "s")}</div>` +
          (q.ch ? `<div class="bt" style="grid-template-columns:${Math.max(...q.ch.map((x) => x.length)) > 4 ? "1fr 1fr" : "repeat(4,1fr)"}">${q.ch.map((x, i) => btn(H(x), "rep", i)).join("")}</div>`
            : `${q.aide ? `<div class="tx">💡 ${H(q.aide)}</div>` : ""}<input class="in" id="ch" placeholder="Écris le mot…" autocapitalize="off" autocomplete="off"><div class="bt">${btn("Valider", "val", null, "p")}</div>`);
      };
      const rep = (juste) => { S.i++; if (juste) S.ok++; S.bien = juste; S.fb = juste ? pick(HD.BRAVO) : pick(HD.RATE) + " C'était : " + S.q.rep; S.etat = "fb"; draw(); };
      G = {act: (a, d) => {
        if (a === "lire") return say(parle(S.q.parle || S.q.q || S.q.g));
        if (a === "rep" && S.etat === "q") return rep(+d === S.q.bonne);
        if (a === "val" && S.etat === "q") { const t = norm($("#ch").value); if (!t) return; return rep(S.q.ok.includes(t)); }
        if (a === "suiv") return suiv(); if (a === "re") return jouer();
      }};
      suiv();
    };
    n == null ? (n = 0, choix()) : choix();
  }

  /* ---------- Sudoku ---------- */
  function sudokuMenu() {
    titre("Sudoku", menu); G = {act: (a, d) => sudoku(+d)};
    V.innerHTML = `<div class="c"><h1>🔢 Sudoku</h1><div class="tx">Choisis la taille</div></div><div class="bt">${btn("Petit 4×4 (facile)", "s", 4)}${btn("Moyen 6×6", "s", 6)}${btn("Grand 9×9", "s", 9, "s")}</div>`;
  }
  function sudoku(n) {
    const F = {4: [2, 2, 9], 6: [2, 3, 20], 9: [3, 3, 38]}, [br, bc, dn] = F[n];
    const mot = (r, c) => (bc * (r % br) + Math.floor(r / br) + c) % n, ordre = (k, g) => shuf([...Array(n / g).keys()]).flatMap((b) => shuf([...Array(g).keys()]).map((x) => b * g + x));
    const RO = ordre(0, br), CO = ordre(0, bc), dig = shuf([...Array(n).keys()]);
    const sol = RO.map((r) => CO.map((c) => dig[mot(r, c)] + 1)), fixe = sample([...Array(n * n).keys()], dn);
    const g = sol.map((l, r) => l.map((v, c) => fixe.includes(r * n + c) ? v : 0)); let sel = null, fini = false;
    const draw = () => {
      titre("Sudoku " + n + "×" + n, sudokuMenu);
      const cells = []; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const f = fixe.includes(r * n + c), v = g[r][c], er = !f && v && v !== sol[r][c];
        const bord = `border-right:${(c + 1) % bc === 0 && c < n - 1 ? "3px solid #ffd43b" : "0"};border-bottom:${(r + 1) % br === 0 && r < n - 1 ? "3px solid #ffd43b" : "0"}`;
        cells.push(`<button class="cl ${f ? "f" : ""} ${er ? "er" : ""} ${sel && sel[0] === r && sel[1] === c ? "sel" : ""}" style="${bord};font-size:${n === 9 ? 17 : 24}px" data-a="c" data-d="${r},${c}">${v || ""}</button>`);
      }
      V.innerHTML = `<div class="gr" style="grid-template-columns:repeat(${n},1fr)">${cells.join("")}</div>${fini ? `<div class="g">🎉</div><div class="c"><h1>Bravo, c'est réussi !</h1></div>` : `<div class="kb">${[...Array(n).keys()].map((i) => btn(i + 1, "n", i + 1)).join("")}${btn("⌫", "n", 0, "s")}</div><div class="tx">Touche une case, puis un chiffre. Rouge = erreur.</div>`}<div class="bt">${btn("🔁 Nouvelle grille", "new", null, "s")}</div>`;
    };
    G = {act: (a, d) => {
      if (a === "new") return sudoku(n);
      if (a === "c") { const [r, c] = d.split(",").map(Number); if (!fixe.includes(r * n + c)) sel = [r, c]; return draw(); }
      if (a === "n" && sel && !fini) { g[sel[0]][sel[1]] = +d; if (g.every((l, r) => l.every((v, c) => v === sol[r][c]))) { fini = true; ST.last.sudoku = "gagné " + n + "×" + n; save(); } draw(); }
    }};
    draw();
  }

  /* ---------- Mots mêlés ---------- */
  function motsMenu() {
    let th = "animaux"; const T = {animaux: "🐶 Animaux", fruits: "🍓 Fruits", ecole: "✏️ École", espace: "🚀 Espace", mer: "🌊 Mer", noel: "🎄 Noël"};
    titre("Mots mêlés", menu);
    G = {act: (a, d) => { if (a === "th") { th = d; ecran(); } else motsmeles(th, +d); }};
    const ecran = () => { V.innerHTML = `<div class="c"><h1>🔎 Mots mêlés</h1><div class="tx">Choisis un thème</div></div><div class="bt" style="grid-template-columns:1fr 1fr">${Object.keys(T).map((k) => btn(T[k], "th", k, k === th ? "p" : "s")).join("")}</div><div class="tx">Taille</div><div class="bt">${btn("Facile (8×8, 6 mots)", "t", 8)}${btn("Grand (10×10, 9 mots, en diagonale)", "t", 10, "s")}</div>`; };
    ecran();
  }
  function motsmeles(th, n) {
    const mots = shuf(HD.MM_THEMES[th].filter((m) => m.length <= n)), nb = n === 8 ? 6 : 9;
    const dirs = n === 8 ? [[0, 1], [1, 0]] : [[0, 1], [1, 0], [1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1], [-1, 1]];
    let grille, liste;
    for (let essai = 0; essai < 50; essai++) {
      grille = Array(n * n).fill(""); liste = [];
      for (const m of mots) {
        if (liste.length >= nb) break;
        for (let t = 0; t < 80; t++) {
          const [dr, dc] = pick(dirs), r = ri(0, n - 1), c = ri(0, n - 1), er = r + dr * (m.length - 1), ec = c + dc * (m.length - 1);
          if (er < 0 || er >= n || ec < 0 || ec >= n) continue;
          const cs = [...m].map((l, i) => [r + dr * i, c + dc * i, l]); if (cs.some(([a, b, l]) => grille[a * n + b] && grille[a * n + b] !== l)) continue;
          cs.forEach(([a, b, l]) => grille[a * n + b] = l); liste.push({m, cs: cs.map(([a, b]) => a * n + b), ok: false}); break;
        }
      }
      if (liste.length >= Math.min(nb, mots.length)) break;
    }
    grille = grille.map((l) => l || String.fromCharCode(ri(65, 90)));
    let deb = null; const PAL = ["#2f9e44", "#1c7ed6", "#9c36b5", "#f76707", "#e64980", "#0ca678", "#f4b400", "#7048e8", "#e03131"];
    const draw = () => {
      titre("Mots mêlés", motsMenu); const col = {}; liste.forEach((w, i) => w.ok && w.cs.forEach((x) => col[x] = PAL[i % PAL.length]));
      const fin = liste.every((w) => w.ok);
      V.innerHTML = `<div class="wl">${liste.map((w) => `<span class="${w.ok ? "ok" : ""}">${w.m}</span>`).join("")}</div><div class="gr" style="grid-template-columns:repeat(${n},1fr)">${grille.map((l, i) => `<button class="cl ${deb === i ? "sel" : ""}" style="${col[i] ? "background:" + col[i] : ""};font-size:${n === 10 ? 16 : 20}px" data-a="c" data-d="${i}">${l}</button>`).join("")}</div>${fin ? `<div class="g">🎉</div><div class="c"><h1>Tous les mots sont trouvés !</h1></div>` : `<div class="tx">Touche la première lettre d'un mot, puis sa dernière.</div>`}<div class="bt">${btn("🔁 Nouvelle grille", "new", null, "s")}</div>`;
      if (fin) { ST.last.motsmeles = "gagné"; save(); }
    };
    G = {act: (a, d) => {
      if (a === "new") return motsmeles(th, n);
      if (a !== "c") return; const i = +d;
      if (deb == null) { deb = i; return draw(); }
      const [r1, c1, r2, c2] = [Math.floor(deb / n), deb % n, Math.floor(i / n), i % n], dr = Math.sign(r2 - r1), dc = Math.sign(c2 - c1), L = Math.max(Math.abs(r2 - r1), Math.abs(c2 - c1)) + 1;
      if (deb !== i && (r1 === r2 || c1 === c2 || Math.abs(r2 - r1) === Math.abs(c2 - c1))) {
        const cs = Array.from({length: L}, (_, k) => (r1 + dr * k) * n + c1 + dc * k), s = cs.map((x) => grille[x]).join("");
        const w = liste.find((x) => !x.ok && (x.m === s || x.m === [...s].reverse().join(""))); if (w) w.ok = true;
      }
      deb = null; draw();
    }};
    draw();
  }

  /* ---------- Pendu ---------- */
  function pendu() {
    const mot = pick(HD.PENDU), vies = 7; let jou = [];
    const draw = () => {
      titre("Le Pendu", menu); const err = jou.filter((l) => !mot.includes(l)).length, gagne = [...mot].every((l) => jou.includes(l)), perdu = err >= vies;
      V.innerHTML = `<div class="g big">${["😀", "🙂", "😐", "😟", "😧", "😨", "😱", "💀"][err]}</div><div class="tx">${"❤️".repeat(vies - err)}${"🖤".repeat(err)}</div><div class="g" style="letter-spacing:4px">${[...mot].map((l) => jou.includes(l) || perdu ? l : "_").join(" ")}</div>
      ${gagne ? `<div class="c"><h1>🎉 Bravo !</h1></div>` : perdu ? `<div class="c"><h1>Perdu… le mot était ${mot}</h1></div>` : ""}
      ${gagne || perdu ? "" : `<div class="kb">${[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((l) => `<button class="b ${jou.includes(l) ? (mot.includes(l) ? "ok" : "ko") : ""}" data-a="l" data-d="${l}" ${jou.includes(l) ? "disabled" : ""}>${l}</button>`).join("")}</div>`}
      <div class="bt">${btn("🔁 Un autre mot", "new", null, "s")}</div>`;
      if (gagne || perdu) { ST.last.pendu = gagne ? "gagné" : "perdu"; save(); }
    };
    G = {act: (a, d) => { if (a === "new") return pendu(); if (a === "l" && !jou.includes(d)) { jou.push(d); draw(); } }}; draw();
  }

  /* ---------- Motus ---------- */
  function motus() {
    const mot = pick(HD.MOTUS).toUpperCase(), E = 6, essais = []; let fin = null, msg = "Trouve le mot de 5 lettres ! Il commence par " + mot[0] + ".";
    const retour = (t) => { const r = Array(5).fill("B"), reste = [...mot]; for (let i = 0; i < 5; i++) if (t[i] === mot[i]) { r[i] = "G"; reste[i] = null; } for (let i = 0; i < 5; i++) if (r[i] === "B" && reste.includes(t[i])) { r[i] = "Y"; reste[reste.indexOf(t[i])] = null; } return r; };
    const C = {G: "#2f9e44", Y: "#f4b400", B: "#3b4252"};
    const draw = () => {
      titre("Motus", menu); let cells = "";
      for (let r = 0; r < E; r++) for (let i = 0; i < 5; i++) {
        if (r < essais.length) cells += `<div class="cl" style="background:${C[essais[r][1][i]]}">${essais[r][0][i]}</div>`;
        else cells += `<div class="cl" style="background:#243b55">${r === essais.length && !fin ? (i === 0 ? mot[0] : "·") : ""}</div>`;
      }
      V.innerHTML = `<div class="gr" style="grid-template-columns:repeat(5,1fr);max-width:300px">${cells}</div><div class="tx">${H(msg)}</div><div class="tx" style="font-size:13px">🟩 bonne place · 🟨 dans le mot, mal placée · ⬛ absente</div>
      ${fin ? `<div class="bt">${btn("🔁 Un autre mot", "new", null, "p")}</div>` : `<input class="in" id="ch" maxlength="5" placeholder="Un mot de 5 lettres…" autocapitalize="characters" autocomplete="off"><div class="bt">${btn("Je propose", "val", null, "p")}</div>`}`;
    };
    G = {act: (a) => {
      if (a === "new") return motus(); if (a !== "val" || fin) return;
      const t = norm($("#ch").value).toUpperCase(); if (t.length !== 5) { msg = "Écris un mot de 5 lettres."; return draw(); } if (t[0] !== mot[0]) { msg = "Le mot commence par " + mot[0] + "."; return draw(); }
      essais.push([t, retour(t)]);
      if (t === mot) { fin = "gagne"; msg = "🏆 Bravo ! Le mot était " + mot + " (en " + essais.length + " essai" + (essais.length > 1 ? "s" : "") + ")"; ST.last.motus = "gagné"; save(); }
      else if (essais.length >= E) { fin = "perdu"; msg = "Perdu… le mot était " + mot; ST.last.motus = "perdu"; save(); } else msg = "Essai " + (essais.length + 1) + " sur " + E;
      draw();
    }}; draw();
  }

  /* ---------- Mémory ---------- */
  function memoryMenu() { titre("Mémory", menu); G = {act: (a, d) => memory(+d)}; V.innerHTML = `<div class="c"><h1>🧩 Mémory</h1><div class="tx">Retrouve les paires</div></div><div class="bt">${btn("12 cartes (facile)", "m", 6)}${btn("16 cartes", "m", 8)}${btn("20 cartes (difficile)", "m", 10, "s")}</div>`; }
  function memory(p) {
    const cartes = shuf(sample(HD.MEMO, p).flatMap((e) => [e, e])); let ouv = [], trouvees = new Set(), coups = 0, bloque = false;
    const draw = () => {
      titre("Mémory", memoryMenu); const fin = trouvees.size === cartes.length;
      V.innerHTML = `<div class="tx">Coups : ${coups}</div><div class="gr" style="grid-template-columns:repeat(4,1fr);max-width:340px">${cartes.map((e, i) => { const v = ouv.includes(i) || trouvees.has(i); return `<button class="cl ${trouvees.has(i) ? "d" : v ? "f" : ""}" style="font-size:30px" data-a="c" data-d="${i}">${v ? e : "❓"}</button>`; }).join("")}</div>${fin ? `<div class="g">🎉</div><div class="c"><h1>Bravo, en ${coups} coups !</h1></div>` : ""}<div class="bt">${btn("🔁 Rejouer", "new", null, "s")}</div>`;
      if (fin) { ST.last.memory = coups + " coups"; save(); }
    };
    G = {act: (a, d) => {
      if (a === "new") return memory(p); if (a !== "c" || bloque) return; const i = +d; if (ouv.includes(i) || trouvees.has(i)) return;
      ouv.push(i); draw();
      if (ouv.length === 2) { coups++; bloque = true; const [x, y] = ouv; setTimeout(() => { if (cartes[x] === cartes[y]) { trouvees.add(x); trouvees.add(y); } ouv = []; bloque = false; draw(); }, cartes[x] === cartes[y] ? 400 : 1000); }
    }}; draw();
  }

  /* ---------- Code secret ---------- */
  function mmMenu() { titre("Code secret", menu); G = {act: (a, d) => mastermind(+d)}; V.innerHTML = `<div class="c"><h1>🕵️ Code secret</h1><div class="tx">Trouve la combinaison de couleurs en 10 essais.</div></div><div class="bt">${btn("4 couleurs", "m", 4)}${btn("5 couleurs (difficile)", "m", 5, "s")}</div>`; }
  function mastermind(n) {
    const code = Array.from({length: n}, () => ri(0, 5)), essais = []; let cur = [], fin = null;
    const note = (g) => { let noir = 0; const rc = [], rg = []; g.forEach((x, i) => x === code[i] ? noir++ : (rc.push(code[i]), rg.push(x))); let blanc = 0; rg.forEach((x) => { const k = rc.indexOf(x); if (k >= 0) { blanc++; rc.splice(k, 1); } }); return [noir, blanc]; };
    const pt = (i) => `<span class="d" style="width:34px;height:34px;border-radius:50%;display:inline-block;background:${i == null ? "rgba(255,255,255,.15)" : HD.MM_HEX[i]}"></span>`;
    const draw = () => {
      titre("Code secret", mmMenu);
      V.innerHTML = `${essais.map(([g, [b, w]]) => `<div class="mm">${g.map(pt).join("")}<span class="pg2">⚫ ${b} bien placée${b > 1 ? "s" : ""} · ⚪ ${w} mal placée${w > 1 ? "s" : ""}</span></div>`).join("")}
      ${fin ? `<div class="c"><h1>${fin === "gagne" ? "🏆 Bravo, tu as trouvé !" : "Perdu… le code était :"}</h1><div class="mm">${code.map(pt).join("")}</div></div><div class="bt">${btn("🔁 Rejouer", "new", null, "p")}</div>`
        : `<div class="tx">Essai ${essais.length + 1} sur 10</div><div class="mm">${Array.from({length: n}, (_, i) => pt(cur[i])).join("")}</div><div class="kb">${HD.MM_COUL.map((c, i) => `<button class="b" style="width:52px;height:52px;background:${HD.MM_HEX[i]}" data-a="k" data-d="${i}"></button>`).join("")}</div><div class="bt" style="grid-template-columns:1fr 1fr">${btn("⌫ Effacer", "del", null, "s")}${cur.length === n ? btn("Valider", "ok", null, "p") : ""}</div>`}`;
    };
    G = {act: (a, d) => {
      if (a === "new") return mastermind(n); if (fin) return;
      if (a === "k" && cur.length < n) cur.push(+d); if (a === "del") cur.pop();
      if (a === "ok" && cur.length === n) { const r = note(cur); essais.push([cur, r]); if (r[0] === n) { fin = "gagne"; ST.last.mastermind = "gagné"; save(); } else if (essais.length >= 10) { fin = "perdu"; } cur = []; }
      draw();
    }}; draw();
  }

  /* ---------- Morpion et Puissance 4 (deux joueurs, même téléphone) ---------- */
  function morpion() {
    let g = Array(9).fill(""), tour = "❌", fin = null; const L = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    const draw = () => { titre("Morpion", menu); V.innerHTML = `<div class="c"><h1>${fin === "nul" ? "Égalité !" : fin ? "🏆 " + fin + " gagne !" : "Au tour de " + tour}</h1></div><div class="gr" style="grid-template-columns:repeat(3,1fr);max-width:300px">${g.map((x, i) => `<button class="cl f" style="font-size:42px" data-a="c" data-d="${i}">${x}</button>`).join("")}</div><div class="bt">${btn("🔁 Rejouer", "new", null, "s")}</div>`; };
    G = {act: (a, d) => { if (a === "new") return morpion(); if (a !== "c" || fin || g[d]) return; g[d] = tour; if (L.some((l) => l.every((i) => g[i] === tour))) fin = tour; else if (g.every((x) => x)) fin = "nul"; else tour = tour === "❌" ? "⭕" : "❌"; draw(); }}; draw();
  }
  function puissance() {
    const R = 6, C = 7; let g = Array.from({length: R}, () => Array(C).fill("")), tour = "🔴", fin = null;
    const gagne = (r, c, p) => [[0, 1], [1, 0], [1, 1], [1, -1]].some(([dr, dc]) => { let k = 1; for (const s of [1, -1]) { let a = r + dr * s, b = c + dc * s; while (a >= 0 && a < R && b >= 0 && b < C && g[a][b] === p) { k++; a += dr * s; b += dc * s; } } return k >= 4; });
    const draw = () => { titre("Puissance 4", menu); V.innerHTML = `<div class="c"><h1>${fin === "nul" ? "Égalité !" : fin ? "🏆 " + fin + " gagne !" : "Au tour de " + tour}</h1></div><div class="gr" style="grid-template-columns:repeat(${C},1fr);max-width:380px">${[...Array(C).keys()].map((c) => `<button class="cl f" style="aspect-ratio:auto;height:34px;font-size:16px" data-a="c" data-d="${c}">⬇</button>`).join("")}${g.flatMap((l) => l.map((x) => `<div class="cl" style="font-size:24px">${x || ""}</div>`)).join("")}</div><div class="bt">${btn("🔁 Rejouer", "new", null, "s")}</div>`; };
    G = {act: (a, d) => { if (a === "new") return puissance(); if (a !== "c" || fin) return; const c = +d; let r = R - 1; while (r >= 0 && g[r][c]) r--; if (r < 0) return; g[r][c] = tour; if (gagne(r, c, tour)) fin = tour; else if (g.every((l) => l.every((x) => x))) fin = "nul"; else tour = tour === "🔴" ? "🟡" : "🔴"; draw(); }}; draw();
  }

  window.KF_HORS = {gen};
  menu();
})();
