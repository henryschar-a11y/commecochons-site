/* Retrouver un achat de pack : POST {email} envoie un lien par e-mail, GET ?jeton=... le vérifie.
   Variables Netlify à renseigner (jamais dans le code) :
   - STRIPE_CLE_LECTURE : clé Stripe restreinte, lecture seule (Checkout Sessions, PaymentIntents, Charges)
   - BREVO_CLE_API : clé API Brevo
   - MAIL_EXPEDITEUR : adresse d'envoi validée chez Brevo
   La réponse au POST est la même que l'achat existe ou non, pour ne rien révéler sur les clients. */
import { createHmac, timingSafeEqual } from "node:crypto";

const SITE = "https://commecochons.com";
const CONTACT = "henry.schaer.mavrina@gmail.com";
const DUREE = 24 * 3600 * 1000;
const PACKS = {
  plink_1UkkCvEGDtJVdp7wH8JDJ19s: ["classique"],
  plink_1UkkE3EGDtJVdp7wzTO0GJC6: ["cochons"],
  plink_1UkkFEEGDtJVdp7w371780fm: ["classique", "cochons"]
};

const env = n => process.env[n] || "";
const json = (corps, status = 200) => new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const signer = t => createHmac("sha256", "recuperation:" + env("STRIPE_CLE_LECTURE")).update(t).digest("base64url");

export function creerJeton(packs, maintenant = Date.now()) {
  const t = Buffer.from(JSON.stringify({ p: packs, e: maintenant + DUREE })).toString("base64url");
  return t + "." + signer(t);
}
export function lireJeton(jeton, maintenant = Date.now()) {
  const [t, s, trop] = String(jeton || "").split(".");
  if (!t || !s || trop !== undefined) return null;
  const a = Buffer.from(signer(t)), b = Buffer.from(s);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try { const d = JSON.parse(Buffer.from(t, "base64url")); return d.e > maintenant ? d.p : null; } catch { return null; }
}

async function packsAchetes(email) {
  const packs = new Set();
  for (const adresse of new Set([email, email.toLowerCase()])) {
    let apres = "";
    do {
      const q = new URLSearchParams({ "customer_details[email]": adresse, status: "complete", limit: "100", "expand[]": "data.payment_intent.latest_charge" });
      if (apres) q.set("starting_after", apres);
      const r = await fetch("https://api.stripe.com/v1/checkout/sessions?" + q, { headers: { authorization: "Bearer " + env("STRIPE_CLE_LECTURE") } });
      if (!r.ok) throw new Error("Stripe " + r.status);
      const d = await r.json();
      for (const s of d.data) {
        const rembourse = s.payment_intent?.latest_charge?.refunded === true;
        const memeAdresse = (s.customer_details?.email || "").toLowerCase() === email.toLowerCase();
        if (memeAdresse && s.payment_status === "paid" && !rembourse) (PACKS[s.payment_link] || []).forEach(p => packs.add(p));
      }
      apres = d.has_more ? d.data.at(-1).id : "";
    } while (apres);
  }
  return [...packs];
}

async function envoyer(email, packs) {
  const lien = SITE + "/jouer/#recup=" + creerJeton(packs);
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env("BREVO_CLE_API"), "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: "...Comme cochons", email: env("MAIL_EXPEDITEUR") },
      replyTo: { email: CONTACT },
      to: [{ email }],
      subject: "Vos cartes ...Comme cochons",
      textContent: `Bonjour,\n\nVoici le lien pour retrouver les cartes que vous avez achetées :\n${lien}\n\nOuvrez-le dans le navigateur avec lequel vous voulez jouer. Il est valable 24 heures, et vous pouvez en redemander un à tout moment.\n\nSi vous n'avez rien demandé, ignorez ce message.\n\nHenry et Elisa\n${SITE}`,
      htmlContent: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#3F2C2C;max-width:520px"><p>Bonjour,</p><p>Voici le lien pour retrouver les cartes que vous avez achetées.</p><p style="margin:26px 0"><a href="${lien}" style="background:#A05670;color:#fff;text-decoration:none;font-weight:bold;padding:14px 24px;border-radius:999px;display:inline-block">Retrouver mes cartes</a></p><p>Ouvrez-le dans le navigateur avec lequel vous voulez jouer. Il est valable 24 heures, et vous pouvez en redemander un à tout moment.</p><p>Si vous n'avez rien demandé, ignorez ce message.</p><p>Henry et Elisa</p></div>`
    })
  });
  if (!r.ok) throw new Error("Brevo " + r.status);
}

export default async (req, context) => {
  if (!env("STRIPE_CLE_LECTURE") || !env("BREVO_CLE_API") || !env("MAIL_EXPEDITEUR")) {
    console.error("Récupération d'achat : variables d'environnement manquantes");
    return json({ ok: false, raison: "indisponible" }, 503);
  }
  if (req.method === "GET") {
    const packs = lireJeton(new URL(req.url).searchParams.get("jeton"));
    return packs ? json({ ok: true, packs }) : json({ ok: false, raison: "lien" }, 400);
  }
  if (req.method !== "POST") return json({ ok: false }, 405);
  if (!(req.headers.get("content-type") || "").startsWith("application/json")) return json({ ok: false }, 415);
  let email = "";
  try { email = String((await req.json()).email || "").trim(); } catch {}
  if (email.length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(email)) return json({ ok: false, raison: "email" }, 400);
  /* Traité après la réponse : le temps de réponse ne trahit pas l'existence d'un achat. */
  context.waitUntil((async () => {
    try {
      const packs = await packsAchetes(email);
      if (packs.length) await envoyer(email, packs);
      console.log("Récupération d'achat :", packs.length ? "lien envoyé" : "aucun achat trouvé");
    } catch (e) { console.error("Récupération d'achat :", e.message); }
  })());
  return json({ ok: true });
};

export const config = { path: "/api/retrouver", rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] } };
