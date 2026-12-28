// Añade a la consulta los casos semanales de onco-daily (data/casos.json).
import { validaCaso, aSimulador, TUMORES } from "./validaCaso.js";
const URL_CASOS = "https://raw.githubusercontent.com/mortego96/onco-daily/main/data/casos.json", K = "consulta-hpb-casos";
const refs = Object.fromEntries([...Object.keys(REF), ...Object.keys(ENS)].map((k) => [k, ENS[k] ? JSON.stringify(ENS[k]) + (FT[k] || "") : REF[k][0]]));
// Solo se publican los casos aprobados. En modo autor se ven también los borradores.
let autor = false; try { autor = localStorage.getItem("autor") === "1"; } catch {}
function mete(d) {
  let n = 0;
  for (const c of Array.isArray(d?.casos) ? d.casos : []) try {
    if (c?.aprobado !== true && !autor) continue;
    if (CASOS.some((x) => x.id === c?.id)) continue;
    const e = validaCaso(c, refs);
    if (e.length) { console.warn("Caso descartado", c?.id, e); continue; }
    CASOS.push({ ...aSimulador(c), auto: c.aprobado !== true }); n++;
  } catch (e) { console.warn("Caso ilegible", e); }
  if (n) CASOS.sort((a, b) => TUMORES.indexOf(a.tum) - TUMORES.indexOf(b.tum));
  return n;
}
try { mete(JSON.parse(localStorage.getItem(K))); } catch {}
fetch(URL_CASOS + "?t=" + Date.now()).then((r) => (r.ok ? r.json() : null)).then((d) => {
  if (!d) return;
  if (mete(d)) dispatchEvent(new Event("casosnuevos"));
  try { localStorage.setItem(K, JSON.stringify(d)); } catch {}
}).catch(() => {});
