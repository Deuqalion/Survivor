/* ============================================================
   SURVIVOR-NAJEMCA.JS
   Mechaniki walki klasy NAJEMCA (broń: Sztylet, item: Sztylet 2).
   Ładować PO survivor-game.js i survivor-kostur.js
   (korzysta z jego ruchZPodkrokami i naAreniePoz).

   Id umiejętności (z survivor-bronie.js) -> mechanika Najemcy:
     elektryczna = Bliźniaki          ognista   = Skaczące ostrze
     odlamkowa   = Cięcie             magiczna  = Instynkt zabójcy
     potrojna    = Adrenalina         wampiryczna = Wampiryzm (obsługuje survivor-game.js)

   Zwykły atak: srebrny sztylet, obrażenia FIZYCZNE, przebija wrogów (+15% za każdego).
   Skaczące ostrze, Cięcie i dobicie znaku zadają obrażenia MAGICZNE:
     (Podstawowe obrażenia + zabici) * mnożnik * (1 + Obrażenia umiejętności %)
   ============================================================ */

/* ---------- wartości wg liczby ulepszeń p = 0..4 ---------- */

const BLIZNIAKI_CO_S = [18, 17, 16, 15, 14];
const BLIZNIAKI_CZAS_S = [6, 8, 10, 12, 14];

const SKACZACE_CO_S = [10, 9.5, 9, 8.5, 8];
const SKACZACE_MNOZNIK = [0.85, 0.9, 0.95, 1, 1.05];
const SKACZACE_ZNAK_MNOZNIK = [0.68, 0.76, 0.84, 0.92, 1];   // max: dobicie = mnożnik Skaczącego * ten współczynnik

const CIECIE_CO_S = [6, 5.5, 5, 4.5, 4];
const CIECIE_MNOZNIK = [0.65, 0.75, 0.85, 0.95, 1.05];
const CIECIE_PROMIEN = 300;
const CIECIE_KRADZIEZ_OU = 0.375;          // max: (0,375 x OU)% prędkości ruchu wroga -> nam
const CIECIE_CZAS_KRADZIEZY_MS = 3000;
const CIECIE_MAX_SPOWOLNIENIE = 0.9;       // zabezpieczenie przy bardzo wysokich OU

const INSTYNKT_BAZA = [10, 13, 16, 19, 22];
const INSTYNKT_OU = 0.15;                  // + (0,15 x OU)% za każde poprzednie trafienie tego samego wroga
const INSTYNKT_MAX_OU = 0.4375;            // max: +(0,4375 x OU)% dla celów poniżej 40% max PŻ
const INSTYNKT_PROG_PZ = 0.4;

const ADRENALINA_CO_S = [180, 165, 150, 135, 120];
const ADRENALINA_RUCH_OU = 0.375;          // max: (0,375 x OU)% prędkości ruchu przy aktywnej tarczy

/* ---------- stałe techniczne ---------- */

const NAJEMCA_PREDKOSC_ZWYKLEGO = 1100;
const NAJEMCA_PROMIEN_TRAFIENIA = 10;
const NAJEMCA_PREDKOSC_SKACZACEGO = 950;
const NAJEMCA_ZASIEG_ODBICIA = 300;       // kolejny cel najdalej 300 px od poprzedniego
const NAJEMCA_DYSTANS_UPADKU = 150;        // px za ostatnim trafionym wrogiem
const NAJEMCA_PROMIEN_PODNIESIENIA = 42;
const NAJEMCA_MAX_SZTYLETOW_NA_ZIEMI = 12;
const NAJEMCA_MARGINES_ARENY = 300;
const NAJEMCA_MIN_DYSTANS_OD_POSTACI = 300;
const NAJEMCA_MIN_ODSTEP_BLIZNIAKOW = 350;   // klony z jednej salwy nie pojawiają się obok siebie
const NAJEMCA_CZAS_POJAWIANIA_MS = 500;
const NAJEMCA_OPOZNIENIE_PIERWSZEGO_UZYCIA_MS = 500;

const NAJEMCA_TYPY_POCISKOW = ["sztyletZwykly", "sztyletSkaczacy"];

/* ---------- stan ---------- */

let najemcaBliznieta = [];
let najemcaSztylety = [];            // sztylety leżące na ziemi
let najemcaEfekty = [];
let najemcaBliznietaMs = 0;
let najemcaSkaczaceMs = 0;
let najemcaCiecieMs = 0;
let najemcaTarcza = false;
let najemcaTarczaMs = 0;
let najemcaRuchBonus = 0;            // Cięcie (max): ukradziona prędkość ruchu (%), nie kumuluje się
let najemcaRuchDo = 0;

function czyNajemca() {
  return typeof aktualnaBron !== "undefined" && aktualnaBron === "najemca";
}

function jestPociskNajemcy(p) {
  return NAJEMCA_TYPY_POCISKOW.includes(p.typ);
}

function resetujNajemce() {
  najemcaBliznieta = [];
  najemcaSztylety = [];
  najemcaEfekty = [];
  najemcaBliznietaMs = 0;
  najemcaSkaczaceMs = 0;
  najemcaCiecieMs = 0;
  najemcaTarcza = false;
  najemcaTarczaMs = 0;
  najemcaRuchBonus = 0;
  najemcaRuchDo = 0;
}

/* ---------- pomocnicze ---------- */

function najemcaOU() {
  const s = stan[1].staty || {};
  return s.obrazeniaUmiejetnosci || 0;
}

function najemcaMax(id) {
  return poziomUmiejetnosci(id) >= MAX_POZIOM_UMIEJETNOSCI;
}

function najemcaDodajEfekt(e) {
  if (najemcaEfekty.length > 260) najemcaEfekty.shift();
  najemcaEfekty.push(e);
}

function najemcaNajblizszyWrog(x, y, wykluczone, maxDystans) {
  let wynik = null, min = maxDystans === undefined ? Infinity : maxDystans;
  for (const w of wrogowie) {
    if (w.hp <= 0 || (wykluczone && wykluczone.has(w.id))) continue;
    const d = Math.hypot(w.x - x, w.y - y);
    if (d <= min) { min = d; wynik = w; }
  }
  return wynik;
}

function najemcaOdrzut(tekst, kolor) {
  efekty.push({
    typ: "tekst", x: postac.x, y: postac.y - 32, tekst, kolor,
    rozmiar: 22, zycie: 700, zycieMax: 700
  });
}

/* ---------- hooki dla survivor-game.js ---------- */

/* Adrenalina: tarcza pochłania następny atak. Zwraca true, jeśli atak zablokowano. */
function pochlonTarczaNajemcy() {
  if (!czyNajemca() || !najemcaTarcza) return false;
  const p = poziomUmiejetnosci("potrojna");
  najemcaTarcza = false;
  najemcaTarczaMs = czasUmiejetnosciMs(ADRENALINA_CO_S[Math.max(0, p)]);
  if (typeof rundaStaty !== "undefined") rundaStaty.bloki += 1;
  najemcaOdrzut("🛡️ TARCZA 🛡️", "#7fd8ff");
  najemcaDodajEfekt({ typ: "pekniecieTarczy", zycie: 450, zycieMax: 450 });
  return true;
}

/* Prędkość ruchu (%): ukradziona przez Cięcie + Adrenalina przy aktywnej tarczy (oba tylko na max poziomie). */
function bonusPredkosciRuchuNajemcy() {
  if (!czyNajemca()) return 0;
  let b = 0;
  if (najemcaTarcza && najemcaMax("potrojna")) b += ADRENALINA_RUCH_OU * najemcaOU();
  if (czasWirt() < najemcaRuchDo) b += najemcaRuchBonus;
  return b;
}

/* ---------- obrażenia ---------- */

function najemcaMnoznikInstynktu(w, klucz) {
  const p = poziomUmiejetnosci("magiczna");
  if (p < 0) return 1;
  const ou = najemcaOU();
  const n = (w.najemcaInstynkt && w.najemcaInstynkt[klucz]) || 0;
  let bonus = n * (INSTYNKT_BAZA[p] + INSTYNKT_OU * ou) / 100;
  if (p >= MAX_POZIOM_UMIEJETNOSCI && w.hp < w.maxHp * INSTYNKT_PROG_PZ) bonus += INSTYNKT_MAX_OU * ou / 100;
  return 1 + bonus;
}

/* Jedno trafienie umiejętnością z Instynktem zabójcy (osobne stosy: "skaczace" i "ciecie"). */
function najemcaUderz(w, staty1, mnoznik, klucz, zrodlo, xZ, yZ) {
  if (!w || w.hp <= 0) return 0;
  const m = mnoznik * najemcaMnoznikInstynktu(w, klucz);
  const dmg = wykonajAtakMagiczny(w, staty1, xZ, yZ, m, { zrodlo, bezLinii: true });
  if (poziomUmiejetnosci("magiczna") >= 0) {
    w.najemcaInstynkt = w.najemcaInstynkt || {};
    w.najemcaInstynkt[klucz] = (w.najemcaInstynkt[klucz] || 0) + 1;
  }
  return dmg;
}

/* Znak (max Skaczące ostrze): kolejne trafienie Skaczącym ostrzem lub Cięciem konsumuje znak. */
function najemcaObsluzZnak(w, staty1, xZ, yZ, czySkaczace) {
  if (!w || w.hp <= 0) return;
  if (w.najemcaZnak) {
    const mn = w.najemcaZnak;
    w.najemcaZnak = null;
    najemcaDodajEfekt({ typ: "znakPekniecie", x: w.x, y: w.y, zycie: 320, zycieMax: 320 });
    wykonajAtakMagiczny(w, staty1, xZ, yZ, mn, {
      zrodlo: "ognista", bezLinii: true,
      przesuniecieDmg: { x: 22, y: -14 }   // lekko z boku, żeby nie nachodziło na główne obrażenia
    });
  }
  const pS = poziomUmiejetnosci("ognista");
  if (czySkaczace && pS >= MAX_POZIOM_UMIEJETNOSCI && w.hp > 0) {
    w.najemcaZnak = SKACZACE_MNOZNIK[pS] * SKACZACE_ZNAK_MNOZNIK[pS];
  }
}

function najemcaTrafienieSkaczace(w, staty1, xZ, yZ) {
  const p = poziomUmiejetnosci("ognista");
  if (p < 0) return;
  najemcaDodajEfekt({ typ: "iskry", x: w.x, y: w.y, zycie: 380, zycieMax: 380, ziarno: Math.random() * 100 });
  najemcaUderz(w, staty1, SKACZACE_MNOZNIK[p], "skaczace", "ognista", xZ, yZ);
  najemcaObsluzZnak(w, staty1, xZ, yZ, true);
}

function najemcaCzyWrogWZasiegu(x, y) {
  return wrogowie.some(w => w.hp > 0 && Math.hypot(w.x - x, w.y - y) <= CIECIE_PROMIEN + promienWroga(w));
}

/* Cięcie wokół (x, y) — gracza, bliźniaka albo podniesionego sztyletu. */
function najemcaWykonajCiecie(x, y) {
  const p = poziomUmiejetnosci("odlamkowa");
  const staty1 = stan[1].staty;
  if (p < 0 || !staty1) return false;

  najemcaDodajEfekt({ typ: "ciecie", x, y, zycie: 420, zycieMax: 420, obrot: Math.random() * Math.PI * 2 });

  const max = p >= MAX_POZIOM_UMIEJETNOSCI;
  const sila = Math.min(CIECIE_MAX_SPOWOLNIENIE, CIECIE_KRADZIEZ_OU * najemcaOU() / 100);
  let spowolniono = false;

  wrogowie.slice().forEach(w => {
    if (w.hp <= 0) return;
    if (Math.hypot(w.x - x, w.y - y) > CIECIE_PROMIEN + promienWroga(w)) return;
    najemcaUderz(w, staty1, CIECIE_MNOZNIK[p], "ciecie", "odlamkowa", x, y);
    if (w.hp <= 0) return;
    najemcaObsluzZnak(w, staty1, x, y, false);
    if (max && w.hp > 0 && sila > 0) {
      w.spowolnionyDoCzasu = czasWirt() + CIECIE_CZAS_KRADZIEZY_MS;
      w.silaSpowolnienia = sila;
      spowolniono = true;
    }
  });

  if (max && spowolniono) {
    // ta sama wartość trafia do nas; odświeża czas, nie kumuluje się
    najemcaRuchBonus = sila * 100;
    najemcaRuchDo = czasWirt() + CIECIE_CZAS_KRADZIEZY_MS;
  }
  return true;
}

/* ---------- Skaczące ostrze ---------- */

/* Rzuca sztylet z punktu (x, y) w najbliższego wroga. Zwraca false, gdy nie ma celu. */
function najemcaRzucSztylet(x, y) {
  const p = poziomUmiejetnosci("ognista");
  if (p < 0) return false;
  const pierwszy = najemcaNajblizszyWrog(x, y, null);
  if (!pierwszy) return false;
  const d = Math.hypot(pierwszy.x - x, pierwszy.y - y) || 1;
  pociskiGracza.push({
    typ: "sztyletSkaczacy",
    x, y,
    dx: (pierwszy.x - x) / d, dy: (pierwszy.y - y) / d,
    xZ: x, yZ: y,
    cel: pierwszy,
    uzyte: new Set(),
    trafienia: 0,
    maxTrafien: 1 + p,                    // 1 cel + [0/1/2/3/4] dodatkowych
    faza: "lot",
    obrot: 0,
    ostX: x, ostY: y
  });
  return true;
}

function najemcaRozpocznijLadowanie(p) {
  p.faza = "ladowanie";
  let kx = p.dx, ky = p.dy;
  const dl = Math.hypot(kx, ky);
  if (dl < 0.001) { kx = 1; ky = 0; } else { kx /= dl; ky /= dl; }
  // 150 px za ostatnim trafionym wrogiem (gdy nikogo nie trafił — od miejsca, w którym jest)
  const baseX = p.trafienia > 0 ? p.ostX : p.x;
  const baseY = p.trafienia > 0 ? p.ostY : p.y;
  const dystans = p.trafienia > 0 ? NAJEMCA_DYSTANS_UPADKU : 0;
  p.lx = Math.max(24, Math.min(canvas.width - 24, baseX + kx * dystans));
  p.ly = Math.max(24, Math.min(canvas.height - 24, baseY + ky * dystans));
}

function najemcaAktualizujSkaczacy(p, dtMs, staty1) {
  p.obrot += dtMs * 0.03;
  let ruch = NAJEMCA_PREDKOSC_SKACZACEGO * dtMs / 1000;
  let straznik = 0;

  while (ruch > 0 && straznik++ < 8) {
    let tx, ty, wrog = null;

    if (p.faza === "lot") {
      if (!p.cel || p.cel.hp <= 0) p.cel = najemcaNajblizszyWrog(p.x, p.y, p.uzyte, p.trafienia > 0 ? NAJEMCA_ZASIEG_ODBICIA : undefined);
      if (!p.cel) { najemcaRozpocznijLadowanie(p); continue; }
      wrog = p.cel;
      tx = wrog.x; ty = wrog.y;
    } else {
      tx = p.lx; ty = p.ly;
    }

    const dx = tx - p.x, dy = ty - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const r = wrog ? promienWroga(wrog) + 6 : 3;
    const droga = Math.max(0, d - r);

    p.dx = dx / d; p.dy = dy / d;

    if (droga > ruch) {
      p.x += p.dx * ruch; p.y += p.dy * ruch;
      ruch = 0;
      break;
    }

    p.x += p.dx * droga; p.y += p.dy * droga;
    ruch -= droga;

    if (wrog) {
      p.uzyte.add(wrog.id);
      p.trafienia += 1;
      p.ostX = wrog.x; p.ostY = wrog.y;
      najemcaTrafienieSkaczace(wrog, staty1, p.x, p.y);
      p.cel = null;
      if (p.trafienia >= p.maxTrafien) najemcaRozpocznijLadowanie(p);
    } else {
      // sztylet upada i wbija się w ziemię
      najemcaSztylety.push({ x: p.lx, y: p.ly, wiek: 0, kat: (Math.random() - 0.5) * 0.5 });
      if (najemcaSztylety.length > NAJEMCA_MAX_SZTYLETOW_NA_ZIEMI) najemcaSztylety.shift();
      najemcaDodajEfekt({ typ: "upadek", x: p.lx, y: p.ly, zycie: 420, zycieMax: 420 });
      return false;
    }
  }
  return true;
}

/* ---------- Bliźniaki ---------- */

function najemcaLosujPozycjeBlizniaka(zajete) {
  const m = Math.min(NAJEMCA_MARGINES_ARENY, canvas.width * 0.3, canvas.height * 0.3);
  let najlepsza = null;
  for (let i = 0; i < 80; i++) {
    const x = m + Math.random() * Math.max(1, canvas.width - 2 * m);
    const y = m + Math.random() * Math.max(1, canvas.height - 2 * m);
    const d = Math.hypot(x - postac.x, y - postac.y);
    // odstęp od już wylosowanych klonów z tej samej salwy (dąży do NAJEMCA_MIN_ODSTEP_BLIZNIAKOW)
    const dK = (zajete || []).reduce((min, z) => Math.min(min, Math.hypot(x - z.x, y - z.y)), Infinity);
    if (d >= NAJEMCA_MIN_DYSTANS_OD_POSTACI && dK >= NAJEMCA_MIN_ODSTEP_BLIZNIAKOW) return { x, y };
    const wynik = Math.min(d, NAJEMCA_MIN_DYSTANS_OD_POSTACI) + Math.min(dK, NAJEMCA_MIN_ODSTEP_BLIZNIAKOW);
    if (!najlepsza || wynik > najlepsza.wynik) najlepsza = { x, y, wynik };
  }
  return najlepsza;   // arena zbyt mała na idealne warunki: bierzemy najdalszy punkt
}

function najemcaPrzywolajBliznieta(p) {
  const ile = p >= MAX_POZIOM_UMIEJETNOSCI ? 2 : 1;
  const zajete = najemcaBliznieta.filter(b => b.faza === "pojawia").map(b => ({ x: b.x, y: b.y }));
  for (let i = 0; i < ile; i++) {
    const poz = najemcaLosujPozycjeBlizniaka(zajete);
    if (poz) zajete.push(poz);
    if (!poz) continue;
    najemcaBliznieta.push({
      x: poz.x, y: poz.y,
      faza: "pojawia",
      wiek: 0,
      aktywnyMs: 0,
      zycieMs: BLIZNIAKI_CZAS_S[p] * 1000,
      skaczaceMs: 0,
      ciecieMs: 0,
      dym: [],
      dymMs: 0
    });
  }
  while (najemcaBliznieta.length > 4) najemcaBliznieta.shift();
}

function najemcaAktualizujBliznieta(dtMs) {
  najemcaBliznieta = najemcaBliznieta.filter(b => {
    b.wiek += dtMs;

    // dym: białe smużki unoszące się wokół kopii
    b.dymMs -= dtMs;
    while (b.dymMs <= 0) {
      b.dymMs += 55;
      const kat = Math.random() * Math.PI * 2;
      b.dym.push({
        x: b.x + Math.cos(kat) * (6 + Math.random() * 16),
        y: b.y + Math.sin(kat) * (6 + Math.random() * 14),
        vx: (Math.random() - 0.5) * 18,
        vy: -(18 + Math.random() * 26),
        r: 4 + Math.random() * 5,
        zycie: 700 + Math.random() * 400,
        zycieMax: 1100
      });
    }
    b.dym.forEach(d => { d.zycie -= dtMs; d.x += d.vx * dtMs / 1000; d.y += d.vy * dtMs / 1000; d.r += dtMs * 0.004; });
    b.dym = b.dym.filter(d => d.zycie > 0);

    if (b.faza === "pojawia") {
      if (b.wiek >= NAJEMCA_CZAS_POJAWIANIA_MS) {
        b.faza = "aktywny";
        najemcaDodajEfekt({ typ: "dymWybuch", x: b.x, y: b.y, zycie: 450, zycieMax: 450 });
      }
      return true;
    }

    b.aktywnyMs += dtMs;
    if (b.aktywnyMs >= b.zycieMs) {
      najemcaDodajEfekt({ typ: "dymWybuch", x: b.x, y: b.y, zycie: 600, zycieMax: 600 });
      return false;
    }
    if (b.aktywnyMs < NAJEMCA_OPOZNIENIE_PIERWSZEGO_UZYCIA_MS) return true;   // 0,5 s po pojawieniu: pierwsze użycie

    // kopia używa tych samych umiejętności, w tych samych odstępach co my
    const pS = poziomUmiejetnosci("ognista");
    if (pS >= 0) {
      b.skaczaceMs -= dtMs;
      if (b.skaczaceMs <= 0 && najemcaRzucSztylet(b.x, b.y)) b.skaczaceMs = czasUmiejetnosciMs(SKACZACE_CO_S[pS]);
    }
    const pC = poziomUmiejetnosci("odlamkowa");
    if (pC >= 0) {
      b.ciecieMs -= dtMs;
      if (b.ciecieMs <= 0 && najemcaWykonajCiecie(b.x, b.y)) {   // klon tnie zawsze, także gdy nikogo nie ma w pobliżu
        b.ciecieMs = czasUmiejetnosciMs(CIECIE_CO_S[pC]);
      }
    }
    return true;
  });
}

/* ---------- ATAK GRACZA ---------- */

function atakNajemcy(cel, staty1) {
  const dx = cel.x - postac.x, dy = cel.y - postac.y;
  const d = Math.hypot(dx, dy) || 1;
  pociskiGracza.push({
    typ: "sztyletZwykly",
    x: postac.x, y: postac.y,
    dx: dx / d, dy: dy / d,
    trafieni: new Set(),
    mnoznikPrzebicia: 1,
    obrot: 0
  });
}

/* ---------- aktualizacja ---------- */

function aktualizujNajemce(dtMs) {
  if (!czyNajemca()) return;
  const staty1 = stan[1].staty;
  if (!staty1) return;

  najemcaEfekty.forEach(e => e.zycie -= dtMs);
  najemcaEfekty = najemcaEfekty.filter(e => e.zycie > 0);
  najemcaSztylety.forEach(s => s.wiek += dtMs);

  // Bliźniaki: przywołanie
  const pB = poziomUmiejetnosci("elektryczna");
  if (pB >= 0) {
    najemcaBliznietaMs -= dtMs;
    if (najemcaBliznietaMs <= 0) {
      najemcaPrzywolajBliznieta(pB);
      najemcaBliznietaMs = czasUmiejetnosciMs(BLIZNIAKI_CO_S[pB]);
    }
  }
  najemcaAktualizujBliznieta(dtMs);

  // Skaczące ostrze: rzut co x s (gdy nie ma celu — próbuje dalej)
  const pS = poziomUmiejetnosci("ognista");
  if (pS >= 0) {
    najemcaSkaczaceMs -= dtMs;
    if (najemcaSkaczaceMs <= 0 && najemcaRzucSztylet(postac.x, postac.y)) {
      najemcaSkaczaceMs = czasUmiejetnosciMs(SKACZACE_CO_S[pS]);
    }
  }

  // Cięcie: co x s, gdy ktoś jest w zasięgu
  const pC = poziomUmiejetnosci("odlamkowa");
  if (pC >= 0) {
    najemcaCiecieMs -= dtMs;
    if (najemcaCiecieMs <= 0 && najemcaCzyWrogWZasiegu(postac.x, postac.y) && najemcaWykonajCiecie(postac.x, postac.y)) {
      najemcaCiecieMs = czasUmiejetnosciMs(CIECIE_CO_S[pC]);
    }
  }

  // Podniesienie sztyletu z ziemi = Cięcie
  if (najemcaSztylety.length) {
    najemcaSztylety = najemcaSztylety.filter(s => {
      if (Math.hypot(s.x - postac.x, s.y - postac.y) > NAJEMCA_PROMIEN_PODNIESIENIA) return true;
      najemcaDodajEfekt({ typ: "iskry", x: s.x, y: s.y, zycie: 380, zycieMax: 380, ziarno: Math.random() * 100 });
      if (poziomUmiejetnosci("odlamkowa") >= 0) najemcaWykonajCiecie(postac.x, postac.y);
      return false;
    });
  }

  // Adrenalina: odnowienie tarczy
  const pA = poziomUmiejetnosci("potrojna");
  if (pA < 0) {
    najemcaTarcza = false;
  } else if (!najemcaTarcza) {
    najemcaTarczaMs -= dtMs;
    if (najemcaTarczaMs <= 0) {
      najemcaTarcza = true;
      if (typeof renderujStatyGracza === "function") renderujStatyGracza();
    }
  }
}

/* Zwraca true, jeśli pocisk ma zostać (false = usuń). */
function aktualizujPociskNajemcy(p, dtMs, staty1) {
  if (!staty1) return naAreniePoz(p);

  if (p.typ === "sztyletSkaczacy") return najemcaAktualizujSkaczacy(p, dtMs, staty1);

  if (p.typ === "sztyletZwykly") {
    p.obrot += dtMs * 0.04;
    return ruchZPodkrokami(p, NAJEMCA_PREDKOSC_ZWYKLEGO, dtMs, pk => {
      for (const w of wrogowie.slice()) {
        if (w.hp <= 0 || pk.trafieni.has(w.id)) continue;
        if (Math.hypot(w.x - pk.x, w.y - pk.y) > promienWroga(w) + NAJEMCA_PROMIEN_TRAFIENIA) continue;
        pk.trafieni.add(w.id);
        wykonajPojedynczyAtak(w, staty1, pk.x, pk.y, pk.mnoznikPrzebicia);
        pk.mnoznikPrzebicia += WZROST_DMG_NA_PRZEBICIE;
      }
      return false;   // przebija — leci dalej
    });
  }
  return naAreniePoz(p);
}

/* ---------- rysowanie ---------- */

/* Sztylet: ostrze w górę od punktu (0,0) lokalnego układu; szer = skala szerokości (do obrotu wokół osi). */
function najemcaRysujSztylet(x, y, kat, skala, szer, glow) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(kat);
  ctx.scale(skala * szer, skala);
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 12; }

  // ostrze
  const g = ctx.createLinearGradient(-4, 0, 4, 0);
  g.addColorStop(0, "#9aa0a8");
  g.addColorStop(0.5, "#f4f6f8");
  g.addColorStop(1, "#8b9199");
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(4.2, 3);
  ctx.lineTo(-4.2, 3);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = "#3a1018";
  ctx.stroke();

  // jelec i rękojeść
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#4a0f1c";
  ctx.fillRect(-7, 3, 14, 2.6);
  ctx.fillStyle = "#1c1214";
  ctx.fillRect(-1.8, 5.6, 3.6, 8);
  ctx.beginPath();
  ctx.arc(0, 14.4, 2.2, 0, Math.PI * 2);
  ctx.fillStyle = "#7a1f33";
  ctx.fill();
  ctx.restore();
}

/* Zwraca true, jeśli pocisk został narysowany. */
function rysujPociskNajemcy(p) {
  if (p.typ === "sztyletZwykly") {
    const kat = Math.atan2(p.dy, p.dx) + Math.PI / 2;
    ctx.save();
    ctx.lineCap = "round";
    const dl = 70;
    const g = ctx.createLinearGradient(p.x - p.dx * dl, p.y - p.dy * dl, p.x, p.y);
    g.addColorStop(0, "rgba(200, 205, 215, 0)");
    g.addColorStop(1, "rgba(225, 230, 240, 0.6)");
    ctx.beginPath();
    ctx.moveTo(p.x - p.dx * dl, p.y - p.dy * dl);
    ctx.lineTo(p.x, p.y);
    ctx.lineWidth = 4;
    ctx.strokeStyle = g;
    ctx.stroke();
    ctx.restore();
    najemcaRysujSztylet(p.x, p.y, kat, 0.85, 1, "#c9d2e0");
    return true;
  }

  if (p.typ === "sztyletSkaczacy") {
    ctx.save();
    ctx.lineCap = "round";

    // długa, szeroka smuga: czarny / czerwony / bordowy wir
    const dlS = 190;
    const gS = ctx.createLinearGradient(p.x - p.dx * dlS, p.y - p.dy * dlS, p.x, p.y);
    gS.addColorStop(0, "rgba(110, 12, 36, 0)");
    gS.addColorStop(0.6, "rgba(150, 16, 44, 0.35)");
    gS.addColorStop(1, "rgba(225, 40, 66, 0.6)");
    ctx.shadowColor = "#b3122c";
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(p.x - p.dx * dlS, p.y - p.dy * dlS);
    ctx.lineTo(p.x, p.y);
    ctx.lineWidth = 16;
    ctx.strokeStyle = gS;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const kolory = ["rgba(8,6,8,", "rgba(215,32,56,", "rgba(110,12,36,"];
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      const px = p.x - p.dx * i * 11;
      const py = p.y - p.dy * i * 11;
      const wir = Math.sin(p.obrot * 0.8 + i * 0.9) * 11 * t;
      ctx.beginPath();
      ctx.arc(px - p.dy * wir, py + p.dx * wir, 10 * (1 - t * 0.55), 0, Math.PI * 2);
      ctx.fillStyle = kolory[i % 3] + (0.55 * (1 - t)).toFixed(3) + ")";
      ctx.fill();
    }
    ctx.restore();

    // rozmyte kopie sztyletu za nim + właściwy (większy niż zwykły atak)
    for (let i = 4; i >= 1; i--) {
      ctx.globalAlpha = 0.14 * (5 - i);
      najemcaRysujSztylet(p.x - p.dx * i * 14, p.y - p.dy * i * 14, p.obrot - i * 0.8, 1.5, 1, null);
    }
    ctx.globalAlpha = 1;
    najemcaRysujSztylet(p.x, p.y, p.obrot, 1.65, 1, "#c0152f");
    return true;
  }
  return false;
}

/* Pod postacią i wrogami: sztylety wbite w ziemię. */
function rysujPodlozeNajemcy() {
  if (!czyNajemca()) return;
  const t = czasWirt();
  najemcaSztylety.forEach(s => {
    const puls = 0.5 + 0.5 * Math.sin(t * 0.004 + s.x);
    const R = 20 + 3 * puls;   // promień = wielkość bohatera
    ctx.save();
    const g = ctx.createRadialGradient(s.x, s.y, 2, s.x, s.y, R + 6);
    g.addColorStop(0, "rgba(20, 4, 8, 0.75)");
    g.addColorStop(0.6, "rgba(120, 12, 34, 0.45)");
    g.addColorStop(1, "rgba(180, 20, 50, 0)");
    ctx.beginPath();
    ctx.arc(s.x, s.y, R + 6, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.lineDashOffset = -t * 0.02;
    ctx.strokeStyle = `rgba(200, 30, 60, ${0.55 + 0.3 * puls})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(10, 6, 8, 0.8)";
    ctx.beginPath();
    ctx.arc(s.x, s.y, R - 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // srebrny sztylet wbity ostrzem w dół
    najemcaRysujSztylet(s.x, s.y - 4, Math.PI + s.kat, 1.1, 1, "#9b1230");
  });
}

function najemcaRysujDymKopii(b, alfaGlobalna) {
  b.dym.forEach(d => {
    const a = Math.max(0, d.zycie / d.zycieMax) * 0.5 * alfaGlobalna;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(3)})`;
    ctx.fill();
  });
}

/* Na wierzchu: kopie, znaki na wrogach, tarcza, efekty. */
function rysujEfektyNajemcy() {
  if (!czyNajemca()) return;
  const t = czasWirt();

  // znaki (max Skaczące ostrze): sztylet pół na wrogu, pół nad nim, obracający się wokół własnej osi
  wrogowie.forEach(w => {
    if (!w.najemcaZnak || w.hp <= 0) return;
    const r = promienWroga(w);
    const cy = w.y - r * 0.9;
    ctx.save();
    const g = ctx.createRadialGradient(w.x, cy, 0, w.x, cy, 24);
    g.addColorStop(0, "rgba(170, 20, 50, 0.5)");
    g.addColorStop(1, "rgba(170, 20, 50, 0)");
    ctx.beginPath();
    ctx.arc(w.x, cy, 24, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    const szer = Math.max(0.12, Math.abs(Math.cos(t * 0.007 + w.id)));
    najemcaRysujSztylet(w.x, cy, Math.PI, 1.1, szer, "#a8142f");
  });

  // bliźniaki: czarne kopie bohatera + białe dymy
  najemcaBliznieta.forEach(b => {
    const pojawia = b.faza === "pojawia";
    const alfa = pojawia ? Math.min(1, b.wiek / NAJEMCA_CZAS_POJAWIANIA_MS) : 1;

    if (pojawia) {
      // znacznik miejsca pojawienia się
      const u = b.wiek / NAJEMCA_CZAS_POJAWIANIA_MS;
      ctx.save();
      ctx.globalAlpha = 0.6 * (1 - u * 0.4);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(b.x, b.y, 44 - 24 * u, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    najemcaRysujDymKopii(b, alfa);

    ctx.save();
    ctx.globalAlpha = alfa;
    ctx.shadowColor = "rgba(255, 255, 255, 0.65)";
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 20, 0, Math.PI * 2);
    ctx.fillStyle = "#07070a";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#4b4d55";
    ctx.stroke();
    ctx.restore();
  });

  // tarcza Adrenaliny: błękitna obwódka wokół bohatera
  if (najemcaTarcza) {
    ctx.save();
    ctx.shadowColor = "#5cc8ff";
    ctx.shadowBlur = 14;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = `rgba(110, 205, 255, ${0.8 + 0.15 * Math.sin(t * 0.008)})`;
    ctx.beginPath();
    ctx.arc(postac.x, postac.y, 27, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  najemcaEfekty.forEach(e => {
    const zyje = Math.max(0, e.zycie / e.zycieMax);   // 1 -> 0
    const u = 1 - zyje;
    ctx.save();
    ctx.lineCap = "round";

    if (e.typ === "ciecie") {
      // wirujące, szybkie srebrne sztylety w czarno-czerwono-bordowej poświacie
      const R = CIECIE_PROMIEN * Math.min(1, u * 2.2);
      ctx.globalAlpha = Math.min(1, zyje * 1.6);
      for (let k = 0; k < 3; k++) {
        const rr = R * (1 - k * 0.08);
        ctx.beginPath();
        ctx.arc(e.x, e.y, rr, 0, Math.PI * 2);
        ctx.lineWidth = 7 - k * 2;
        ctx.strokeStyle = ["rgba(8,6,8,0.55)", "rgba(200,28,52,0.5)", "rgba(110,14,38,0.55)"][k];
        ctx.stroke();
      }
      const ile = 14;
      for (let i = 0; i < ile; i++) {
        const kat = e.obrot + i * Math.PI * 2 / ile + u * 9;
        const rr = R * (0.55 + 0.45 * ((i % 3) / 2));
        const px = e.x + Math.cos(kat) * rr;
        const py = e.y + Math.sin(kat) * rr;
        najemcaRysujSztylet(px, py, kat + Math.PI / 2 + u * 14, 0.8, 1, "#a5142e");
      }
    }

    else if (e.typ === "iskry") {
      ctx.globalAlpha = zyje;
      for (let i = 0; i < 10; i++) {
        const kat = e.ziarno + i * Math.PI * 2 / 10;
        const d0 = 6 + 22 * u, d1 = d0 + 9;
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(kat) * d0, e.y + Math.sin(kat) * d0);
        ctx.lineTo(e.x + Math.cos(kat) * d1, e.y + Math.sin(kat) * d1);
        ctx.lineWidth = 2.4;
        ctx.shadowColor = "#c0152f";
        ctx.shadowBlur = 8;
        ctx.strokeStyle = i % 3 === 0 ? "#f2f4f7" : (i % 3 === 1 ? "#d3203a" : "#6e0e26");
        ctx.stroke();
      }
    }

    else if (e.typ === "znakPekniecie") {
      ctx.globalAlpha = zyje;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#b3122c";
      ctx.shadowColor = "#b3122c";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 10 + 26 * u, 0, Math.PI * 2);
      ctx.stroke();
    }

    else if (e.typ === "upadek") {
      ctx.globalAlpha = zyje * 0.8;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#c01a38";
      ctx.beginPath();
      ctx.arc(e.x, e.y, 8 + 30 * u, 0, Math.PI * 2);
      ctx.stroke();
    }

    else if (e.typ === "dymWybuch") {
      for (let i = 0; i < 9; i++) {
        const kat = i * Math.PI * 2 / 9;
        const d = 8 + 34 * u;
        ctx.beginPath();
        ctx.arc(e.x + Math.cos(kat) * d, e.y + Math.sin(kat) * d - 12 * u, 7 + 8 * u, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${(zyje * 0.4).toFixed(3)})`;
        ctx.fill();
      }
    }

    else if (e.typ === "pekniecieTarczy") {
      ctx.globalAlpha = zyje;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#8fdcff";
      ctx.shadowColor = "#5cc8ff";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(postac.x, postac.y, 27 + 22 * u, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  });
}
