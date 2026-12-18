/* Ma famille : même contenu, rangé en groupes clairs (Famille, Repas et courses, Accueil, Agenda Google, Notifications, Stockage, Administration, Compte).
   Les modules ajoutent leurs blocs un par un (<h2> + contenu) ; on les regroupe ici, sans toucher à leur code. Les groupes se replient et se rouvrent. */
(function () {
  "use strict";
  if (typeof VIEWS === "undefined" || typeof VIEWS.foyer !== "function") return;
  const base = VIEWS.foyer;
  /* titre du bloc -> groupe */
  const GROUPE = {
    "Membres": "famille", "Inviter quelqu'un": "famille",
    "Repas": "repas", "Carnet de menus": "repas",
    "Personnalisation de l’accueil": "accueil",
    "Agenda Google": "agenda", "Tâches dans Google Agenda": "agenda",
    "Réglages": "notif",
    "Espace de stockage": "stock", "Mémoire sur ce téléphone": "stock",
    "Cloud du foyer": "admin",
    "Comptes du Carnet de menus": "admin",
    "Compte": "compte"
  };
  const GROUPES = [
    { id: "famille", titre: "Ma famille", aide: "Membres et invitations", ouvert: true, icone: "👨‍👩‍👧" },
    { id: "repas", titre: "Repas et courses", aide: "Couverts, Carnet de menus", icone: "🍽️" },
    { id: "accueil", titre: "Accueil", aide: "Fonds d’écran", icone: "🖼️" },
    { id: "agenda", titre: "Agenda Google", aide: "Calendriers et tâches", icone: "📅" },
    { id: "notif", titre: "Notifications", aide: "Rappels et autorisations", icone: "🔔" },
    { id: "stock", titre: "Stockage", aide: "Photos, documents, mémoire du téléphone", icone: "💾" },
    { id: "admin", titre: "Administration", aide: "Comptes du Carnet de menus", icone: "🛡️" },
    { id: "autres", titre: "Autres réglages", aide: "", icone: "⚙️" },
    { id: "compte", titre: "Compte", aide: "Connexion et départ du foyer", ouvert: true, icone: "👤" }
  ];
  const ouverts = new Set(GROUPES.filter(g => g.ouvert).map(g => g.id));
  document.addEventListener("toggle", e => {
    const d = e.target;
    if (!d || !d.matches || !d.matches("details.fam-group")) return;
    if (d.open) ouverts.add(d.dataset.fam); else ouverts.delete(d.dataset.fam);
  }, true);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  VIEWS.foyer = function () {
    const html = base.apply(this, arguments);
    if (typeof html !== "string" || !html.includes("<h2>")) return html;
    const morceaux = html.split(/(?=<h2[ >])/);
    const tete = morceaux[0].startsWith("<h2") ? "" : morceaux.shift();
    const rangs = {};
    for (const m of morceaux) {
      const titre = (m.match(/^<h2[^>]*>([\s\S]*?)<\/h2>/) || [, ""])[1].replace(/<[^>]*>/g, "").trim();
      const corps = m.replace(/^<h2[^>]*>[\s\S]*?<\/h2>/, "");
      const g = GROUPE[titre] || "autres";
      (rangs[g] = rangs[g] || []).push({ titre, corps });
    }
    let out = tete;
    for (const g of GROUPES) {
      const l = rangs[g.id];
      if (!l || !l.length) continue;
      /* un seul bloc dans le groupe : son titre devient inutile ; sinon on le garde comme sous-titre */
      const inner = l.map(b => (l.length > 1 || g.id === "autres" ? `<h3 class="fam-sub">${esc(b.titre)}</h3>` : "") + b.corps).join("");
      out += `<details class="fam-group" data-fam="${g.id}"${ouverts.has(g.id) ? " open" : ""}>
        <summary><span class="fam-ico" aria-hidden="true">${g.icone}</span><span class="fam-tt"><b>${esc(g.titre)}</b>${g.aide ? `<small>${esc(g.aide)}</small>` : ""}</span><span class="fam-chev" aria-hidden="true">›</span></summary>
        <div class="fam-body">${inner}</div></details>`;
    }
    return out;
  };
})();
