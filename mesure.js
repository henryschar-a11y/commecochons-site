/* Mesure d'audience Google Analytics 4, avec consentement.
   Rien n'est chargé chez Google et aucun cookie n'est posé tant que le visiteur n'a pas accepté.
   ID_GA4 vide = ni bandeau, ni Google Analytics. */
(function () {
  const ID_GA4 = "G-H57TQ2C3D0";
  const CLE = "cc_mesure", DUREE = 182 * 24 * 3600 * 1000; /* on redemande après 6 mois */
  const actif = /^G-[A-Z0-9]+$/.test(ID_GA4);
  let charge = false, bandeau = null;

  function choix() {
    try {
      const c = JSON.parse(localStorage.getItem(CLE));
      return c && Date.now() - c.date < DUREE ? c.choix : null;
    } catch (e) { return null; }
  }
  function memoriser(v) {
    try { localStorage.setItem(CLE, JSON.stringify({ choix: v, date: Date.now() })); } catch (e) {}
  }

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }

  function charger() {
    window["ga-disable-" + ID_GA4] = false;
    if (charge) return;
    charge = true;
    gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    gtag("js", new Date());
    const reglages = {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_expires: 182 * 24 * 3600,
      cookie_update: false
    };
    /* Le retour de paiement ne doit pas être compté comme une visite venue de Stripe. */
    if (/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//.test(document.referrer)) reglages.ignore_referrer = "true";
    gtag("config", ID_GA4, reglages);
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + ID_GA4;
    document.head.appendChild(s);
  }
  function couper() {
    window["ga-disable-" + ID_GA4] = true;
    const domaines = ["", "; domain=" + location.hostname, "; domain=." + location.hostname.replace(/^www\./, "")];
    document.cookie.split(";").map(c => c.split("=")[0].trim()).filter(n => /^_ga/.test(n)).forEach(n =>
      domaines.forEach(d => { document.cookie = n + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/" + d; }));
  }

  /* Envoie un événement, seulement si le visiteur a accepté. */
  window.mesurer = function (nom, infos) {
    if (actif && charge && choix() === "oui") gtag("event", nom.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 40), infos || {});
  };

  function decider(v) {
    memoriser(v);
    if (bandeau) { bandeau.remove(); bandeau = null; }
    if (v === "oui") { charger(); evenementsDePage(); } else couper();
  }

  function afficher() {
    if (bandeau) return;
    if (!document.getElementById("mesure-style")) {
      const st = document.createElement("style");
      st.id = "mesure-style";
      st.textContent = `
#mesure{position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;max-width:460px;margin:0 auto;box-sizing:border-box;padding:16px 18px;border-radius:18px;background:#fffdf8;color:#3F2C2C;box-shadow:0 8px 30px rgba(63,44,44,.28);font:600 15px/1.45 Nunito,"League Spartan",system-ui,sans-serif;text-align:left}
#mesure p{margin:0 0 12px;font-size:15px;color:#3F2C2C}
#mesure a{color:#8A4560;text-decoration:underline}
#mesure div{display:flex;gap:10px}
#mesure button{flex:1;min-height:44px;margin:0;padding:10px 12px;border:2px solid #A05670;border-radius:999px;background:#fff;color:#8A4560;font-family:inherit;font-size:15px;font-weight:700;line-height:1.2;cursor:pointer}
#mesure button:focus-visible{outline:3px solid #4D7AB0;outline-offset:2px}
@media print{#mesure{display:none}}`;
      document.head.appendChild(st);
    }
    bandeau = document.createElement("section");
    bandeau.id = "mesure";
    bandeau.setAttribute("aria-label", "Choix des cookies");
    bandeau.innerHTML = `<p>On peut utiliser les cookies de Google Analytics pour mesurer les visites et améliorer le site\u202f? Aucune publicité. Vous pouvez changer d'avis à tout moment. <a href="/politique-confidentialite.html#cookies">En savoir plus</a></p><div><button type="button" data-v="non">Refuser</button><button type="button" data-v="oui">Accepter</button></div>`;
    bandeau.querySelectorAll("button").forEach(b => b.addEventListener("click", () => decider(b.dataset.v)));
    document.body.appendChild(bandeau);
  }

  let pageEnvoyee = false;
  function evenementsDePage() {
    if (pageEnvoyee) return;
    pageEnvoyee = true;
    const nom = document.documentElement.dataset.mesure;
    if (!nom) return;
    /* Une seule fois par onglet : recharger la page ne recompte pas. */
    try { if (sessionStorage.getItem("cc_" + nom)) return; sessionStorage.setItem("cc_" + nom, "1"); } catch (e) {}
    window.mesurer(nom);
  }

  if (!actif) {
    document.addEventListener("DOMContentLoaded", () => document.querySelectorAll("[data-cookies]").forEach(a => { a.style.display = "none"; }));
    return;
  }
  if (choix() === "oui") charger();
  document.addEventListener("DOMContentLoaded", () => {
    const c = choix();
    if (c === "oui") evenementsDePage();
    if (c === null) { couper(); afficher(); }
    document.querySelectorAll("[data-cookies]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); afficher(); }));
    document.querySelectorAll("[data-pack-direct]").forEach(a => a.addEventListener("click", () => {
      const id = "pack_" + a.dataset.packDirect, prix = Number(a.dataset.prix);
      window.mesurer("begin_checkout", { currency: "EUR", value: prix, items: [{ item_id: id, item_name: id, price: prix, quantity: 1 }] });
    }));
    document.querySelectorAll("[data-offre]").forEach(a => a.addEventListener("click", () => {
      if (/stripe\.com/.test(a.href)) window.mesurer("begin_checkout", { currency: "EUR", value: 24.99, items: [{ item_id: "pratique", item_name: "Comme cochons Pratique", price: 24.99, quantity: 1 }] });
    }));
  });
})();
