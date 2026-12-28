// Comprueba un caso generado antes de que llegue a la app.
// El mismo archivo se usa en el generador (Node) y en el simulador (navegador).
export const TUMORES = ["Páncreas", "Vía biliar", "Hepatocarcinoma", "Neuroendocrino"];
// Esquemas anatómicos ya dibujados: el modelo elige uno por su nombre.
export const ESQUEMAS = {
  "páncreas, cabeza": { t: [[262, 285, 16]], bile: 1 },
  "páncreas, cuerpo": { t: [[370, 230, 17]] },
  "páncreas, cola": { t: [[432, 211, 16]] },
  "páncreas con metástasis hepáticas": { t: [[380, 228, 16], [110, 110, 11], [175, 95, 9], [95, 170, 9]] },
  "hígado, lesión única": { t: [[150, 110, 20]] },
  "hígado, lesiones múltiples": { t: [[120, 120, 17], [205, 95, 12], [285, 85, 10], [95, 180, 9]] },
  "hígado cirrótico, lesión única": { t: [[150, 100, 16]], cirr: 1 },
  "hígado cirrótico, lesiones múltiples": { t: [[120, 120, 17], [205, 95, 12], [285, 85, 10]], cirr: 1 },
  "hilio hepático": { t: [[238, 170, 14]], bile: 1 },
  "íleon con metástasis hepáticas": { t: [[165, 362, 9], [100, 120, 13], [160, 95, 10], [215, 120, 9]], ileo: 1 },
  "sin tumor visible": { t: [] },
};
const txt = (x, a, b) => typeof x === "string" && x.trim().length >= a && x.length <= b;
const cifras = (t) => String(t).replace(/(\d)\.(\d{3})(?!\d)/g, "$1$2").replace(/,/g, ".");
// Solo se vigilan las cifras con aspecto de resultado: decimales, porcentajes, meses y HR.
const resultados = (t) => [...cifras(t).matchAll(/(HR\s*)?(\d+(?:\.\d+)?)(\s*%|\s*meses)?/g)]
  .filter((m) => m[1] || m[3] || m[2].includes(".")).map((m) => Number(m[2]));

// refs: { clave: "texto con todo lo que se puede citar de ese estudio" }
export function validaCaso(c, refs) {
  const e = [], mal = (m) => e.push(m);
  if (!c || typeof c !== "object") return ["no es un objeto"];
  if (!/^g-[a-z0-9-]{3,40}$/.test(c.id || "")) mal("id incorrecto");
  if (!TUMORES.includes(c.tum)) mal("tumor no reconocido");
  if (!Object.hasOwn(ESQUEMAS, c.esquema || "")) mal("esquema no reconocido");
  if (!txt(c.quien, 8, 40) || !txt(c.motivo, 10, 90) || !txt(c.ea, 20, 400) || !txt(c.ap, 3, 300) || !txt(c.hoIni, 10, 300)) mal("falta un texto o es demasiado largo");
  if (![0, 1, 2, 3, 4].includes(c.ecog)) mal("ECOG incorrecto");
  if (!c.labs || typeof c.labs !== "object" || Object.keys(c.labs).length > 7 || Object.entries(c.labs).some(([k, v]) => k === "__proto__" || !txt(k, 1, 30) || !txt(v, 1, 30))) mal("analítica incorrecta");
  const n = c.n && typeof c.n === "object" ? c.n : {}, ks = Object.keys(n);
  if (!Object.hasOwn(n, c.ini || "")) { mal("el nodo inicial no existe"); return e; }
  const D = ks.filter((k) => n[k]?.t === "d");
  if (D.length < 3 || D.length > 6) mal("debe tener entre 3 y 6 decisiones");
  if (ks.length > 8) mal("demasiados nodos");
  for (const k of ks) {
    const q = n[k];
    if (q?.t === "f") { if (!txt(q.p, 20, 500)) mal(`${k}: falta el cierre`); continue; }
    if (q?.t !== "d") { mal(`${k}: tipo de nodo no admitido`); continue; }
    if (!txt(q.h, 5, 70) || !txt(q.p, 20, 600)) mal(`${k}: enunciado incorrecto`);
    if (q.in && (typeof q.in !== "object" || (q.in.d != null && !(q.in.d >= 0 && q.in.d <= 1500)) || (q.in.ho != null && !txt(q.in.ho, 3, 300)))) mal(`${k}: entrada incorrecta`);
    if (!Array.isArray(q.o) || q.o.length < 3 || q.o.length > 5) { mal(`${k}: debe tener de 3 a 5 opciones`); continue; }
    if (q.o.filter((o) => o?.v === 3).length !== 1) mal(`${k}: debe haber una sola opción de elección`);
    if (!q.o.some((o) => o?.v < 2)) mal(`${k}: falta una opción claramente peor`);
    for (const [i, o] of q.o.entries()) {
      const w = `${k}, opción ${i + 1}`;
      if (!o || typeof o !== "object") { mal(`${w}: vacía`); continue; }
      if (!txt(o.l, 5, 160) || !txt(o.f, 20, 500) || !txt(o.x, 5, 300)) mal(`${w}: texto incorrecto`);
      if (![0, 1, 2, 3].includes(o.v)) mal(`${w}: puntuación incorrecta`);
      if (!(o.d >= 0 && o.d <= 1500)) mal(`${w}: duración incorrecta`);
      if (!Object.hasOwn(n, o.go || "")) mal(`${w}: lleva a un nodo que no existe`);
      const ev = Array.isArray(o.ev) ? o.ev : [];
      if (ev.length > 3 || ev.some((r) => !Object.hasOwn(refs, r))) mal(`${w}: cita una referencia que no está en la lista`);
      if (/\[(?:I|II|III|IV|V)\s*,/.test(o.f || "")) mal(`${w}: atribuye un grado de recomendación`);
      const ok = new Set(ev.filter((r) => Object.hasOwn(refs, r)).flatMap((r) => (cifras(refs[r]).match(/\d+(?:\.\d+)?/g) || []).map(Number)));
      for (const x of resultados(o.f)) if (!ok.has(x)) mal(`${w}: la cifra ${x} no figura en los estudios que cita`);
    }
  }
  if (!D.some((k) => n[k].o?.some?.((o) => o?.ev?.length))) mal("ninguna decisión cita un estudio");
  if (e.length) return e;
  // Todas las rutas terminan, sin bucles, y todos los nodos se usan.
  const vis = new Set(), pila = new Set();
  const ve = (k) => { if (pila.has(k)) { mal("hay un bucle"); return; } if (vis.has(k)) return; vis.add(k); pila.add(k); for (const o of n[k].o || []) ve(o.go); pila.delete(k); };
  ve(c.ini);
  if (vis.size !== ks.length) mal("hay nodos sueltos");
  return e;
}

// Deja solo los campos conocidos y lo pasa al formato del simulador.
export function aSimulador(c) {
  const n = {};
  for (const [k, q] of Object.entries(c.n)) n[k] = q.t === "f" ? { t: "f", p: q.p } : { t: "d", h: q.h, p: q.p, in: { d: q.in?.d || 0, ho: q.in?.ho || "" }, o: q.o.map((o) => ({ l: o.l, v: o.v, f: o.f, x: o.x, d: o.d, go: o.go, ho: typeof o.ho === "string" ? o.ho.slice(0, 300) : "", ev: o.ev || [] })) };
  return { id: c.id, tum: c.tum, quien: c.quien, motivo: c.motivo, ea: c.ea, ap: c.ap, labs: { ...c.labs }, ecog: c.ecog, les: ESQUEMAS[c.esquema], vars: { A: "Versión única" }, ini: c.ini, hoIni: c.hoIni, n, auto: true, creado: String(c.creado || "") };
}
