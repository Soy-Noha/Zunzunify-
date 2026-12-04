// Zunzunify · Expo SDK 58 (React Native 0.88, React 19). Sin APIs removidas en SDK 58: sin InteractionManager, sin ImageBackground, sin props viejas de StatusBar/Modal.
import React, { useState, useEffect, useRef, useContext, createContext } from 'react';
import { View, Text as RNText, ScrollView, TouchableOpacity as T, TextInput as RNTextInput, Modal, StyleSheet, Platform, StatusBar as RS, Image, Switch, Dimensions, Share, Animated, Easing, Linking } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient as G } from 'expo-linear-gradient';
import { Ionicons as IO } from '@expo/vector-icons';
import { useAudioPlayer, setAudioModeAsync, createAudioPlayer } from 'expo-audio';
import * as ExpoAudio from 'expo-audio';
import * as WebBrowser from 'expo-web-browser';
import * as Crypto from 'expo-crypto';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
// Módulos nativos opcionales: si la app instalada no los trae, no se rompe el arranque (solo se desactiva importar música)
let DocumentPicker = null;
let MediaLibrary = null;
let BlurView = null;
let BlurTargetView = null;
let ViewShot = null;
let Sharing = null;
let VideoMod = null;
try { ViewShot = require('react-native-view-shot'); } catch (e) {}
try { Sharing = require('expo-sharing'); } catch (e) {}
try { VideoMod = require('expo-video'); } catch (e) {}
try { DocumentPicker = require('expo-document-picker'); } catch (e) {}
try { MediaLibrary = require('expo-media-library'); } catch (e) {}
try { const B = require('expo-blur'); BlurView = B.BlurView; BlurTargetView = B.BlurTargetView; } catch (e) {}
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Circle, Path, Rect, Ellipse, G as SvgG, Defs, LinearGradient as SG, RadialGradient as RG, Stop } from 'react-native-svg';

// ======================= CONFIGURA AQUÍ (UN SOLO LUGAR) =======================
const WALLET = {
  trc20: 'TBZb7vt3RvmUFPMTtcH3KUSchpXQ3fpfg9',
  bep20: '0x97CC9f22d2eA05235720F015951A75730458aDA5',
  btc: 'bc1qusej73jm8e9jnjw909atyu4py8w8j0ze9kesk8',
  ltc: 'ltc1qkxqfrfpeyrnfvz8g2hpp4zr5k2mrcxj33enyml',
};
const CARD = {
  tm: '9227-0699-9612-8420',
};
// =============================================================================

// ===== Catálogo en 3 niveles =====
// 1) ZUNZUNIFY: tu música principal (catálogo del admin + artistas de la plataforma), con Canvas y letra.
// 2) MÚSICA LIBRE completa: Jamendo + Free Music Archive + Archive.org.
// 3) DEEZER: solo para descubrir (vista previa de 30 s) con botón "Pedir canción". Nunca se descarga.
const JAMENDO_ID = ''; // client_id gratis de https://devportal.jamendo.com  (vacío = Jamendo apagado)
const FMA_API = { url: '', key: '' }; // La API pública de Free Music Archive cerró en 2018. Si tienes un endpoint compatible, ponlo aquí (vacío = apagado)
const CANVAS_SOLO_PLAN = false; // false = Canvas automático para todos; true = solo planes Ultra y Familiar
const LINK = 'zunzunify://';
const albumOf = s => s.al || `Lo mejor de ${s.a}`;
const parseLyrics = (txt, d) => {
  const rows = (txt || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (!rows.length) return null;
  const re = /^\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]\s*(.*)$/;
  if (rows.some(r => re.test(r))) {
    return rows.map(r => { const m = r.match(re); return m ? { t: Number(m[1]) * 60 + parseFloat(m[2]), l: m[3] } : null; }).filter(x => x && x.l).sort((a, b) => a.t - b.t);
  }
  const step = Math.max(2, (d - 10) / rows.length);
  return rows.map((l, i) => ({ t: 5 + i * step, l, approx: 1 })); // tiempos inventados: no es karaoke real
};
const isSynced = l => Array.isArray(l) && l.length > 0 && !l[0].approx;
// ===== Conexión con Supabase (cuentas reales en la nube) =====
const SB_URL = 'https://ztxqgcgkopfglypydxdk.supabase.co';
const SB_KEY = 'sb_publishable_vTCqcmVhABZLBRXm8Zi7hw_fiPAO5h8';
const SBKEY = 'zunzunify:sb';
let SBT = { a: null, r: null };
const sb = async (path, o = {}) => {
  const h = { apikey: SB_KEY, 'Content-Type': 'application/json' };
  if (o.token) h.Authorization = 'Bearer ' + o.token;
  else if (o.auth !== false && SBT.a) h.Authorization = 'Bearer ' + SBT.a;
  if (o.prefer) h.Prefer = o.prefer;
  let r;
  try { r = await fetch(SB_URL + path, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined }); } catch (e) { return { ok: false, status: 0, j: null }; }
  let j = null; try { j = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, j };
};
const sbSet = j => { sbRevoked = false; SBT = { a: j.access_token, r: j.refresh_token }; AsyncStorage.setItem(SBKEY, JSON.stringify(SBT)).catch(() => {}); };
const sbClear = () => { SBT = { a: null, r: null }; AsyncStorage.removeItem(SBKEY).catch(() => {}); };
// Un solo refresco a la vez: Supabase cambia el refresh token cada vez que se usa
let sbRefreshing = null;
let sbRevoked = false; // true cuando el servidor dice que la sesión ya no vale
const sbRefresh = () => {
  if (!SBT.r) return Promise.resolve(false);
  if (!sbRefreshing) {
    const used = SBT.r;
    sbRefreshing = (async () => {
      const r = await sb('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: used } });
      if (SBT.r !== used) return false; // se cerró o cambió la sesión mientras tanto
      if (r.ok && r.j && r.j.access_token) { sbSet(r.j); return true; }
      if (r.status === 400 || r.status === 401 || r.status === 403) sbRevoked = true;
      return false;
    })().finally(() => { sbRefreshing = null; });
  }
  return sbRefreshing;
};
const sbCall = async (path, o) => { let r = await sb(path, o); if (r.status === 401 && (await sbRefresh())) r = await sb(path, o); return r; };
const sbProfile = async id => { const r = await sbCall('/rest/v1/profiles?id=eq.' + id + '&select=*'); return r.ok && Array.isArray(r.j) ? r.j[0] || null : null; };
const sbPatch = (id, body) => sbCall('/rest/v1/profiles?id=eq.' + id, { method: 'PATCH', body: { ...body, updated_at: new Date().toISOString() }, prefer: 'return=minimal' });
const isCloud = id => typeof id === 'string' && id.length > 20;

// ===== Acceso: Cuenta Zunzunify (correo) y Google, ambos con Supabase Auth =====
const AUTH_REDIRECT = Platform.OS === 'web' && typeof window !== 'undefined' && window.location ? window.location.origin + '/auth-callback' : 'zunzunify://auth-callback';
const PKCEKEY = 'zunzunify:pkce';
if (Platform.OS === 'web') WebBrowser.maybeCompleteAuthSession();
const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
// Parámetros de la dirección de regreso (vienen después de ? o de #)
const urlParams = u => {
  const o = {};
  String(u).split(/[?#]/).slice(1).join('&').split('&').forEach(p => {
    if (!p) return;
    const i = p.indexOf('=');
    const dec = t => { try { return decodeURIComponent(t.replace(/\+/g, ' ')); } catch (e) { return t; } };
    o[dec(i < 0 ? p : p.slice(0, i))] = i < 0 ? '' : dec(p.slice(i + 1));
  });
  return o;
};
const rawError = r => (r && r.j && (r.j.error_description || r.j.msg || r.j.message || r.j.error)) || (r ? 'Error ' + r.status : 'Error desconocido');
// Mensajes claros para los errores comunes; los demás se muestran tal como los envía Supabase
const authError = r => {
  if (r.status === 0) return NETERR;
  const code = (r.j && (r.j.error_code || r.j.code)) || '';
  const raw = String(rawError(r));
  const known = {
    invalid_credentials: 'Correo o contraseña incorrectos',
    user_already_exists: 'Ya existe una cuenta con ese correo. Entra o recupera tu contraseña',
    email_exists: 'Ya existe una cuenta con ese correo. Entra o recupera tu contraseña',
    weak_password: 'La contraseña es demasiado débil: ' + raw,
    same_password: 'La contraseña nueva debe ser distinta de la anterior',
    otp_expired: 'El código no es correcto o ya venció. Pide uno nuevo',
    over_email_send_rate_limit: 'Se enviaron demasiados correos. Espera un rato e inténtalo de nuevo',
    email_address_not_authorized: 'Supabase no puede enviar a ese correo: falta configurar el SMTP propio',
  };
  return known[code] || raw;
};
const NETERR = 'No hay conexión con el servidor. Revisa tu internet';
// ===== Música de artistas: todo pasa por la función "subir-musica" de Supabase (el token del bot vive SOLO allí) =====
const UP_URL = SB_URL + '/functions/v1/subir-musica';
const CLOUDKEY = 'zz_cloud_songs';
const CLOUD_BASE = 1000000; // para no chocar con los ids del catálogo
const MB = 1000000;
const LIMITS = { audio: 20 * MB, cover: 5 * MB, canvas: 10 * MB };
const mediaUrl = (id, k) => `${UP_URL}?m=${id}&k=${k}`;
// ===== Catálogo del admin (artistas, álbumes, canciones): función "admin-musica". El token del Bot 1 vive SOLO en el servidor, nunca en la app =====
const ADM_URL = SB_URL + '/functions/v1/admin-musica';
const ADMKEY = 'zz_adm_catalog';
const ADM_BASE = 2000000; // para no chocar con los ids del catálogo ni de las canciones de artistas
const admMedia = (id, k, t) => `${ADM_URL}?m=${id}&k=${k}${t ? '&t=' + t : ''}`;
const admCall = (q, b, p) => upCall(q, b, p, ADM_URL);
// ===== Pagos automáticos: el Bot 2 Pagos vive SOLO en el servidor (función "bot2-pagos"). La app pide el pedido y espera la confirmación; el token del bot NUNCA va aquí =====
const PAY_URL = SB_URL + '/functions/v1/bot2-pagos';
const payCall = async (a, body) => {
  const go = () => fetch(PAY_URL + '?a=' + a, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + (SBT.a || '') }, body: JSON.stringify(body || {}) });
  try {
    let r = await go();
    if (r.status === 401 && (await sbRefresh())) r = await go();
    let j = null; try { j = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, j };
  } catch (e) { return { ok: false, status: 0, j: null }; }
};
const payRow = r => ({ id: r.id, uid: r.user_id, plan: r.plan, method: r.metodo, amount: Number(r.monto), cur: r.moneda, ref: r.ref || r.txid || '', st: r.estado === 'pagado' ? 'aprobado' : r.estado === 'rechazado' ? 'rechazado' : 'pendiente', date: new Date(r.creado).toLocaleDateString('es'), cloud: true });
const admSong = (r, c) => {
  const al = c.albums.find(x => x.id === r.album_id) || {};
  const ar = c.artists.find(x => x.id === r.artist_id) || {};
  const img = al.has_cover ? admMedia(al.id, 'cover', 'album') : ar.has_cover ? admMedia(ar.id, 'cover', 'artist') : undefined;
  return { id: ADM_BASE + r.id, sid: r.id, adm: true, t: r.title, a: ar.name || 'Artista', g: canonG(r.genre || al.genre) || 'Otro', al: al.title || undefined, d: r.duration || 200, c: HUES[r.id % HUES.length], url: admMedia(r.id, 'audio', 'song'), img };
};
// ===== Pedidos: lo que no tenemos se busca en Deezer y se pide. El Bot 4 publica el pedido en el canal Informes, siempre desde el servidor =====
const REQKEY = 'zz_reqs';
const AVKEY = 'zz_avisos';
const normT = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\(\[][^\)\]]*[\)\]]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const dzSearch = async q => {
  try {
    const [t, a] = await Promise.all([
      fetch('https://api.deezer.com/search/track?limit=6&q=' + encodeURIComponent(q)).then(r => r.json()),
      fetch('https://api.deezer.com/search/album?limit=4&q=' + encodeURIComponent(q)).then(r => r.json()),
    ]);
    return {
      tracks: (t.data || []).map(x => ({ did: x.id, title: x.title_short || x.title, artist: x.artist && x.artist.name, img: x.album && x.album.cover_small, song: x.preview ? dzSong(x) : null })),
      albums: (a.data || []).map(x => ({ did: x.id, title: x.title, artist: x.artist && x.artist.name, img: x.cover_small })),
    };
  } catch (e) { return { tracks: [], albums: [] }; }
};
// ===== Proveedores de música externa =====
const JM_BASE = 1e10, AR_BASE = 2e10, FM_BASE = 3e10, DZ_BASE = 4e10;
const isDzId = id => id >= DZ_BASE && id < DZ_BASE + 1e10;
const EXT_COL = ['#7B5CFF', '#00B4D8', '#06D6A0', '#F4A261', '#E76F51', '#B467FF', '#2EC4B6'];
const hashS = t => { let h = 0; for (const ch of String(t)) h = (h * 31 + ch.charCodeAt(0)) % 900000; return h; };
const jget = async (url, o) => { const r = await fetch(url, o); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const mmss = v => { if (v == null) return 0; const t = String(v); if (t.includes(':')) { const a = t.split(':').map(Number); return a.reduce((x, y) => x * 60 + (y || 0), 0); } return Math.round(Number(t) || 0); };
// Jamendo: canciones completas con licencia Creative Commons
const jmSong = x => ({ id: JM_BASE + Number(x.id), x: 1, free: 'Jamendo', t: x.name, a: x.artist_name, g: 'Libre', al: x.album_name || undefined, d: Number(x.duration) || 200, c: EXT_COL[Number(x.id) % 7], url: x.audio, img: x.image || x.album_image || undefined, lic: x.license_ccurl || undefined });
const jmFetch = async (q, limit = 10) => {
  if (!JAMENDO_ID) return [];
  try {
    const u = `https://api.jamendo.com/v3.0/tracks/?client_id=${JAMENDO_ID}&format=json&limit=${limit}&audioformat=mp32&imagesize=300` + (q ? `&search=${encodeURIComponent(q)}` : '&order=popularity_week');
    const j = await jget(u);
    return (j.results || []).filter(x => x.audio).map(jmSong);
  } catch (e) { return []; }
};
// Free Music Archive (adaptador del formato clásico; apagado si no hay endpoint)
const fmFetch = async (q, limit = 8) => {
  if (!FMA_API.url) return [];
  try {
    const j = await jget(`${FMA_API.url}?api_key=${encodeURIComponent(FMA_API.key)}&limit=${limit}` + (q ? `&track_title=${encodeURIComponent(q)}` : ''));
    return (j.dataset || []).filter(x => x.track_file || x.track_listen_url).map(x => ({ id: FM_BASE + Number(x.track_id), x: 1, free: 'Free Music Archive', t: x.track_title, a: x.artist_name, g: 'Libre', al: x.album_title || undefined, d: mmss(x.track_duration) || 200, c: EXT_COL[Number(x.track_id) % 7], url: x.track_listen_url || x.track_file, img: x.track_image_file || undefined, lic: x.license_url || undefined }));
  } catch (e) { return []; }
};
// Archive.org: se busca con licencia Creative Commons y la pista real se resuelve al reproducir
const arFetch = async (q, rows = 8) => {
  try {
    const qq = `${q ? `(${q}) AND ` : ''}mediatype:audio AND licenseurl:(*creativecommons.org*)`;
    const u = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(qq)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=licenseurl${q ? '' : '&sort[]=' + encodeURIComponent('downloads desc')}&rows=${rows}&output=json`;
    const j = await jget(u);
    return ((j.response && j.response.docs) || []).map(x => ({ id: AR_BASE + hashS(x.identifier), x: 1, free: 'Archive.org', ar: x.identifier, t: Array.isArray(x.title) ? x.title[0] : x.title || x.identifier, a: (Array.isArray(x.creator) ? x.creator[0] : x.creator) || 'Archive.org', g: 'Libre', d: 200, c: EXT_COL[hashS(x.identifier) % 7], url: null, img: `https://archive.org/services/img/${x.identifier}`, lic: Array.isArray(x.licenseurl) ? x.licenseurl[0] : x.licenseurl }));
  } catch (e) { return []; }
};
const arResolve = async ph => {
  try {
    const m = await jget(`https://archive.org/metadata/${encodeURIComponent(ph.ar)}`);
    const seen = new Set();
    const files = (m.files || []).filter(f => /mp3/i.test(f.format || '') && !seen.has(f.name) && seen.add(f.name))
      .sort((a, b) => (Number(a.track) || 0) - (Number(b.track) || 0) || String(a.name).localeCompare(String(b.name))).slice(0, 40);
    return files.map(f => ({ ...ph, id: AR_BASE + hashS(ph.ar + '/' + f.name), t: f.title || String(f.name).replace(/\.[^.]+$/, '').replace(/^\d+\s*[-._]\s*/, ''), a: f.creator || ph.a, al: (m.metadata && (Array.isArray(m.metadata.title) ? m.metadata.title[0] : m.metadata.title)) || ph.t, d: mmss(f.length) || 200, url: `https://archive.org/download/${encodeURIComponent(ph.ar)}/${String(f.name).split('/').map(encodeURIComponent).join('/')}` }));
  } catch (e) { return []; }
};
// Deezer: solo vista previa de 30 s
const dzSong = x => ({ id: DZ_BASE + Number(x.id), x: 1, dz: 1, did: x.id, t: x.title_short || x.title, a: x.artist && x.artist.name, g: 'Descubrir', al: x.album && x.album.title || undefined, d: 30, fd: x.duration, c: EXT_COL[Number(x.id) % 7], url: x.preview || null, urlAt: Date.now(), img: x.album && (x.album.cover_medium || x.album.cover_small) || undefined });
const dzChart = async () => { try { const j = await jget('https://api.deezer.com/chart/0/tracks?limit=12'); return (j.data || []).filter(x => x.preview).map(dzSong); } catch (e) { return []; } };
// LRCLIB: letra sincronizada tipo karaoke para cualquier canción
const LRC = new Map();
const lrcFetch = async sg => {
  const k = `${normT(sg.a)}|${normT(sg.t)}`;
  if (LRC.has(k)) return LRC.get(k);
  let out = null;
  try {
    const c = await AsyncStorage.getItem('zz_lrc:' + k);
    if (c) { out = c === '-' ? null : JSON.parse(c); LRC.set(k, out); return out; }
    const dur = sg.fd || sg.d;
    const j = await jget(`https://lrclib.net/api/search?track_name=${encodeURIComponent(sg.t)}&artist_name=${encodeURIComponent(sg.a)}`, { headers: { 'Lrclib-Client': 'Zunzunify' } });
    const hits = (Array.isArray(j) ? j : []).filter(x => x.syncedLyrics).sort((a, b) => Math.abs((a.duration || 0) - dur) - Math.abs((b.duration || 0) - dur));
    const best = hits[0];
    if (best && (!dur || !best.duration || Math.abs(best.duration - dur) <= 8)) out = parseLyrics(best.syncedLyrics, best.duration || dur);
  } catch (e) { return null; }
  LRC.set(k, out);
  AsyncStorage.setItem('zz_lrc:' + k, out ? JSON.stringify(out) : '-').catch(() => {});
  return out;
};
// "01 - Título.mp3" -> pista 1, título "Título"
const trackInfo = (name, i) => {
  const m = /^\s*(\d{1,3})\s*[-–._]\s*(.+?)\.mp3$/i.exec(name || '');
  return m ? { n: parseInt(m[1], 10), t: m[2].trim() } : { n: 1000 + i, t: String(name || 'Canción').replace(/\.mp3$/i, '').trim() };
};
const cloudSong = (r, uid) => ({
  id: CLOUD_BASE + r.id, sid: r.id, cloud: true, mine: r.owner === uid, t: r.title, a: r.artist, g: canonG(r.genre), al: r.album || undefined,
  d: r.duration || 200, c: HUES[r.id % HUES.length], url: mediaUrl(r.id, 'audio'), // el reproductor le añade &q=128|256|320 según el plan
  img: r.has_cover ? mediaUrl(r.id, 'cover') : undefined,
  canvasUrl: r.has_canvas ? mediaUrl(r.id, 'canvas') : undefined, cv: (r.has_canvas && r.canvas_on) || undefined,
  lyr: r.lyrics || undefined, lyrics: parseLyrics(r.lyrics, r.duration || 200) || undefined,
});
// XMLHttpRequest: envía archivos del teléfono y permite mostrar el porcentaje
const upSend = (query, body, onPct, base) => new Promise(resolve => {
  const x = new XMLHttpRequest();
  x.open('POST', (base || UP_URL) + query);
  x.setRequestHeader('apikey', SB_KEY);
  if (SBT.a) x.setRequestHeader('Authorization', 'Bearer ' + SBT.a);
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (!isForm) x.setRequestHeader('Content-Type', 'application/json');
  if (onPct && x.upload) x.upload.onprogress = e => { if (e.lengthComputable) onPct(e.loaded / e.total); };
  x.timeout = 180000;
  x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch (e) {} resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, j }); };
  x.onerror = x.ontimeout = () => resolve({ ok: false, status: 0, j: null });
  x.send(isForm ? body : JSON.stringify(body));
});
const upCall = async (query, body, onPct, base) => { let r = await upSend(query, body, onPct, base); if (r.status === 401 && (await sbRefresh())) r = await upSend(query, body, onPct, base); return r; };
const upError = r => (r.status === 0 ? NETERR : r.status === 404 && !r.j?.error ? 'La subida todavía no está activada en el servidor' : r.j?.error || 'No se pudo subir. Inténtalo de nuevo');
const fileForm = f => {
  const fd = new FormData();
  if (Platform.OS === 'web' && f.file) fd.append('file', f.file, f.name);
  else fd.append('file', { uri: f.uri, name: f.name, type: f.type });
  return fd;
};

const GKEY = 'daleplay:v2:g';
const UKEY = 'daleplay:v2:u:';
// ===== Idioma (Español / English) =====
const LANGKEY = 'zz_lang';
let LANG = 'es';
const langSubs = new Set();
const setLang = l => { LANG = l; AsyncStorage.setItem(LANGKEY, l).catch(() => {}); langSubs.forEach(f => f()); };
const EN = { "Música libre":"Free music", "Descubre en Deezer":"Discover on Deezer", "Descubrir en Deezer":"Discover on Deezer", "Canciones completas y gratis, con licencia libre":"Full songs, free, with open licenses", "Vistas previas de 30 s. Si te gusta, pídela":"30 s previews. If you like it, request it", "Canciones completas · Jamendo, Free Music Archive y Archive.org":"Full songs · Jamendo, Free Music Archive and Archive.org", "Vista previa de 30 s · no se descarga · pídela y la traemos":"30 s preview · no downloads · request it and we'll bring it", "Pedir":"Request", "Pedir canción":"Request song", "LIBRE":"FREE", "DEEZER · VISTA PREVIA 30 S":"DEEZER · 30 S PREVIEW", "Deezer es solo para descubrir: las vistas previas no se descargan":"Deezer is for discovery only: previews can't be downloaded", "No se pudo cargar esta pista de Archive.org":"Couldn't load this Archive.org track", "ESTUDIO DE ARTISTA":"ARTIST STUDIO", "Resumen":"Overview", "Música":"Music", "Visual":"Visual", "Audiencia":"Audience", "Portada":"Cover", "Letras":"Lyrics", "Oyentes":"Listeners", "Reproducciones":"Plays", "Canciones":"Songs", "Seguidores":"Followers", "Acciones rápidas":"Quick actions", "Subir canción":"Upload song", "Foto de portada":"Cover photo", "Tus canciones top":"Your top songs", "Mis canciones":"My songs", "Elegir archivo de audio":"Choose audio file", "Toca para cambiarlo":"Tap to change it", "MP3, M4A, WAV, FLAC, OGG, AAC...":"MP3, M4A, WAV, FLAC, OGG, AAC...", "Añadir letra":"Add lyrics", "Editar letra":"Edit lyrics", "Canvas activo":"Canvas on", "Eliminar":"Delete", "Confirmar":"Confirm", "Canción eliminada":"Song deleted", "Guardar letra":"Save lyrics", "Borrar":"Clear", "Letra guardada":"Lyrics saved", "Subir portada":"Upload cover", "Cambiar portada":"Change cover", "Quitar":"Remove", "Aún no tienes foto de portada":"You don't have a cover photo yet", "Foto de portada actualizada":"Cover photo updated", "Se muestra detrás de tu nombre en tu página de artista y en este estudio. Mejor en formato horizontal (16:9).":"It shows behind your name on your artist page and in this studio. Best in landscape (16:9).", "El Canvas es un visual en bucle que reemplaza la portada cuando suena la canción. Actívalo en las canciones que quieras.":"Canvas is a looping visual that replaces the cover while the song plays. Turn it on for any song you like.", "Sube una canción para activar su Canvas.":"Upload a song to turn on its Canvas.", "Sube una canción para añadirle la letra.":"Upload a song to add its lyrics.", "Solo sube letras si tienes los derechos.":"Only upload lyrics if you have the rights.", "Datos de ejemplo":"Sample data", "Ver ejemplo":"See sample", "Mostrando datos de ejemplo para que veas cómo luce el panel.":"Showing sample data so you can see how the panel looks.", "Aún no hay reproducciones. Cuando suenen tus canciones, aquí verás cuántos oyentes tienes por día, semana, mes y año.":"No plays yet. When your songs play, you'll see your listeners by day, week, month and year here.", "Días":"Days", "Semanas":"Weeks", "Meses":"Months", "Años":"Years", "Datos de ejemplo.":"Sample data.", "Ganancias estimadas":"Estimated earnings", "El historial de seguidores se guarda cada día que abres el estudio.":"Follower history is saved each day you open the studio.", "Cálculo de referencia: unos 0,004 USD por reproducción. Las reproducciones cuentan cuando se escuchan tus canciones en esta app.":"Reference estimate: about 0.004 USD per play. Plays count when your songs are played in this app.", "Atardecer del Malecón":"Malecón Sunset", "Zafiro y Oro":"Sapphire & Gold", "Cristal cálido en coral, rosa y ámbar sobre un cielo de ciudad al caer la tarde. Cercano y acogedor.":"Warm glass in coral, rose and amber over a city sky at dusk. Cozy and inviting.", "Azul zafiro profundo con detalles dorados y cristal frío. Elegante, de aire clásico y lujoso.":"Deep sapphire blue with gold details and cool glass. Elegant, classic and luxurious.", "Temas":"Themes", "Original":"Original", "En uso":"In use", "Aplicado":"Applied", "Aplicar":"Apply", "Quitar tema":"Remove theme", "Liquid Glass Tintado":"Tinted Liquid Glass", "Liquid Glass Oscuro":"Dark Liquid Glass", "Aurora Noir":"Aurora Noir", "Elige cómo se ve Zunzunify. Aplica un tema o vuelve al original cuando quieras.":"Choose how Zunzunify looks. Apply a theme or go back to the original anytime.", "Los colores de tu plan: verde y morado, o cian si tienes un plan de pago.":"Your plan colors: green and purple, or cyan if you have a paid plan.", "Cristal líquido teñido con el color de tu plan: superficies translúcidas, bordes de luz y un fondo de color vivo.":"Liquid glass tinted with your plan color: translucent surfaces, light edges and a vivid color backdrop.", "Cristal transparente sobre negro profundo, con contornos finos que siguen los colores de la app.":"Transparent glass over deep black, with thin outlines that follow the app colors.", "Grafito mate con auroras en movimiento y acentos menta y violeta. Sobrio, elegante y premium.":"Matte graphite with moving auroras and mint and violet accents. Sleek, elegant and premium.","Inicio": "Home", "Buscar": "Search", "Biblioteca": "Library", "Premium": "Premium", "Perfil": "Profile", "Tu biblioteca": "Your library", "Todo": "All", "Música": "Music", "Podcasts": "Podcasts", "Ver todo": "See all", "MIX DEL DÍA": "DAILY MIX", "Tu música cubana,": "Your Cuban music,", "lista para ti": "ready for you", "Buenos días": "Good morning", "Buenas tardes": "Good afternoon", "Buenas noches": "Good evening", "Regístrate gratis": "Sign up free", "Iniciar sesión": "Log in", "Inicia sesión": "Log in", "Regístrate": "Sign up", "Tu música vuela contigo": "Your music flies with you", "Regístrate para empezar a escuchar": "Sign up to start listening", "Inicia sesión en Zunzunify": "Log in to Zunzunify", "Registrarte con correo o usuario": "Sign up with email or username", "Continuar con correo o usuario": "Continue with email or username", "Continuar con Google": "Continue with Google", "Continúa con Google": "Continue with Google", "¿Ya tienes cuenta?": "Already have an account?", "¿No tienes cuenta?": "Don't have an account?", "Crea tu cuenta": "Create your account", "Crear cuenta": "Create account", "Usuario o correo": "Username or email", "Contraseña": "Password", "Tu nombre": "Your name", "Cómo quieres que te llamemos": "What should we call you?", "Mantener sesión iniciada": "Keep me signed in", "Un momento…": "One moment…", "Tu correo de Google": "Your Google email", "La cuenta queda vinculada en este dispositivo.": "The account stays linked on this device.", "Escribe tu usuario y tu contraseña": "Enter your username and password", "Escribe tu nombre": "Enter your name", "Escribe un correo válido": "Enter a valid email", "Usuario o contraseña incorrectos": "Wrong username or password", "Ese usuario ya existe. Inicia sesión": "That user already exists. Log in", "La contraseña debe tener al menos 6 caracteres": "Password must be at least 6 characters", "El usuario debe tener al menos 3 caracteres": "Username must be at least 3 characters", "Usa solo letras, números, punto o guion en el usuario": "Use only letters, numbers, dots or dashes in the username", "Demasiados intentos. Espera un momento": "Too many attempts. Wait a moment", "No hay conexión con el servidor. Revisa tu internet": "Can't reach the server. Check your internet", "No se pudo completar. Inténtalo de nuevo": "Couldn't complete. Try again", "No se pudo crear la cuenta. Inténtalo de nuevo": "Couldn't create the account. Try again", "¿Qué quieres escuchar?": "What do you want to listen to?", "Explora por género": "Browse by genre", "Explorar todo": "Browse all", "Búsquedas recientes": "Recent searches", "Mejor resultado": "Top result", "Canciones": "Songs", "Artistas": "Artists", "Álbum": "Album", "Discos": "Albums", "Playlists": "Playlists", "Artista": "Artist", "Populares": "Popular", "Radio": "Radio", "Enlaces": "Links", "Hecho para ti": "Made for you", "Escuchado recientemente": "Recently played", "Descubrimiento semanal": "Discover Weekly", "Según lo que escuchas, nuevo cada semana": "Based on what you play, new every week", "Para tu momento": "For your moment", "Para concentrarte": "To focus", "Para toda la casa": "For the whole house", "Lo más escuchado en la isla": "Most played on the island", "Recomendado para Cuba": "Recommended for Cuba", "Artistas cubanos": "Cuban artists", "Top Cuba": "Top Cuba", "Canciones nuevas para ti cada semana": "New songs for you every week", "Tu Descubrimiento semanal se actualizó": "Your Discover Weekly was updated", "Lo último que oíste": "Last thing you heard", "Lo que más reproduces": "What you play most", "Tu música favorita": "Your favorite music", "Tu música": "Your music", "Mis canciones": "My songs", "Canciones que te gustan": "Liked songs", "Mi playlist": "My playlist", "Tu playlist": "Your playlist", "Mix hecho para ti": "Mix made for you", "Disponibles sin internet": "Available offline", "Aquí no hay nada todavía.": "Nothing here yet.", "Aún no has reproducido nada.": "You haven't played anything yet.", "Aún no has subido música.": "You haven't uploaded music yet.", "Todavía no sigues a nadie. Visita un artista y toca Seguir.": "You don't follow anyone yet. Visit an artist and tap Follow.", "Seguir": "Follow", "Siguiendo": "Following", "Seguidores": "Followers", "seguidores": "followers", "Reproducir": "Play", "Aleatorio": "Shuffle", "Compartir": "Share", "Cancelar": "Cancel", "Listo": "Done", "Volver": "Back", "Aprobar": "Approve", "Rechazar": "Reject", "Restaurar": "Restore", "Mostrar más": "Show more", "Añadir a la cola": "Add to queue", "Añadir a playlist": "Add to playlist", "Añadir canciones": "Add songs", "Reproducir a continuación": "Play next", "Ir al artista": "Go to artist", "Ir al álbum": "Go to album", "Ir a la radio de la canción": "Go to song radio", "Ocultar esta canción": "Hide this song", "Quitar de esta playlist": "Remove from this playlist", "Quitar descarga": "Remove download", "Añadir a Canciones que te gustan": "Add to Liked songs", "Quitar de Canciones que te gustan": "Remove from Liked songs", "Nueva playlist con esta canción": "New playlist with this song", "Nombre de la playlist": "Playlist name", "Añadida a la cola": "Added to queue", "Sonará a continuación": "Will play next", "Playlist creada": "Playlist created", "Playlist añadida a tu biblioteca": "Playlist added to your library", "Reproduciendo ahora": "Now playing", "Tu cola": "Your queue", "Limpiar cola": "Clear queue", "Reproducir en": "Play on", "Altavoz del dispositivo": "Device speaker", "Este teléfono": "This phone", "Temporizador de sueño": "Sleep timer", "Temporizador desactivado": "Timer off", "Al final de la canción": "At end of song", "Se detiene al final de esta canción": "Stops at the end of this song", "Se detendrá al final de esta canción": "Will stop at the end of this song", "Ecualizador": "Equalizer", "Personalizado": "Custom", "Letra no disponible para esta canción": "Lyrics not available for this song", "Las letras con licencia llegarán pronto.": "Licensed lyrics are coming soon.", "Compartir letra": "Share lyrics", "Vista previa de la letra": "Lyrics preview", "Texto copiado para compartir": "Text copied to share", "Enlace copiado": "Link copied", "Enlace compartido": "Link shared", "Enlace no válido": "Invalid link", "Pega un enlace zunzunify://…": "Paste a zunzunify://… link", "Se compartió como texto": "Shared as text", "Los fans también escuchan": "Fans also like", "Lo mejor de": "Best of", "Radio de": "Radio of", "Ajustes y privacidad": "Settings & privacy", "Ajustes": "Settings", "Idioma": "Language", "Cuenta": "Account", "Reproducción": "Playback", "Privacidad": "Privacy", "Almacenamiento": "Storage", "Acerca de": "About", "Avanzado (demo)": "Advanced (demo)", "Calidad de audio": "Audio quality", "Ahorro de datos": "Data saver", "Usa la calidad más baja (128 kbps). Ideal para 3G/4G lento.": "Uses the lowest quality (128 kbps). Ideal for slow 3G/4G.", "Audio 128 kbps": "Audio 128 kbps", "Audio hasta 256 kbps": "Audio up to 256 kbps", "Audio hasta 320 kbps": "Audio up to 320 kbps", "Descargas hasta 320 kbps": "Downloads up to 320 kbps", "Hasta 320 kbps": "Up to 320 kbps", "Hasta 256 kbps y todo offline": "Up to 256 kbps and everything offline", "Sube a Oyente para descargar": "Upgrade to Listener to download", "Calidad 256 kbps: Premium o superior": "256 kbps quality: Premium or higher", "Calidad 320 kbps: Ultra, Familiar o Artista": "320 kbps quality: Ultra, Family or Artist", "Muy alta": "Very high", "Calidad fija en 128 kbps con el plan Gratis. Sube a Oyente para descargar y elegir calidad.": "Fixed 128 kbps quality on the Free plan. Upgrade to Listener to download and choose quality.", "Fundido entre canciones": "Crossfade", "Reproducción automática": "Autoplay", "Al terminar la cola, sigue con canciones parecidas": "When the queue ends, keep playing similar songs", "Artistas y canciones parecidos": "Similar artists and songs", "Modo offline": "Offline mode", "Modo offline: solo tus canciones descargadas": "Offline mode: only your downloaded songs", "Offline: buscando solo en tus descargas.": "Offline: searching only your downloads.", "Solo canciones descargadas (planes de pago)": "Downloaded songs only (paid plans)", "Sesión privada": "Private session", "No guarda historial ni estadísticas mientras esté activa": "Doesn't save history or stats while on", "Historial de reproducción": "Listening history", "Historial": "History", "Borrar historial": "Clear history", "Borrar historial de búsqueda": "Clear search history", "Borrar historial de reproducción": "Clear listening history", "Borrar todo": "Clear all", "Historial borrado": "History cleared", "Historial de búsqueda borrado": "Search history cleared", "Canciones ocultas": "Hidden songs", "Canciones restauradas": "Songs restored", "Canción oculta. Restáurala en Ajustes": "Song hidden. Restore it in Settings", "Quitar todas las descargas": "Remove all downloads", "Descargas eliminadas": "Downloads removed", "Descargas": "Downloads", "Las descargas son para planes de pago": "Downloads are for paid plans", "Las descargas son para planes de pago.": "Downloads are for paid plans.", "Descargando playlist…": "Downloading playlist…", "Cerrar sesión": "Log out", "Versión 1.0.0": "Version 1.0.0", "Conecta unos auriculares o un altavoz Bluetooth y aparecerán aquí.": "Connect headphones or a Bluetooth speaker and they'll show up here.", "El volumen se aplica a las canciones que tengan audio real (campo url).": "Volume applies to songs with real audio (url field).", "Permiso de música denegado": "Music permission denied", "Esas canciones ya están en tu biblioteca": "Those songs are already in your library", "Importar música no está disponible en esta versión de la app": "Importing music isn't available in this version of the app", "Editar nombre": "Edit name", "Cambiar foto": "Change photo", "Foto actualizada": "Photo updated", "No se pudo abrir la galería": "Couldn't open the gallery", "Artista Verificado en Zunzunify": "Verified Artist on Zunzunify", "Artista verificado en Zunzunify": "Verified artist on Zunzunify", "Ya eres Artista Verificado en Zunzunify": "You're now a Verified Artist on Zunzunify", "¡Felicidades!": "Congratulations!", "Insignia de usuario ULTRA": "ULTRA user badge", "Insignia de verificado (+10 mil seguidores)": "Verified badge (+10k followers)", "Insignia dorada (+50 mil seguidores)": "Gold badge (+50k followers)", "Planes": "Plans", "Mis planes": "My plans", "Ver planes": "See plans", "Mejorar plan": "Upgrade plan", "Plan actual": "Current plan", "Ver o cambiar de plan": "View or change plan", "Renueva desde Planes": "Renew from Plans", "Renovar o cambiar de plan": "Renew or change plan", "Ocultar planes": "Hide plans", "PLANES ADQUIRIDOS": "PURCHASED PLANS", "PLANES PARA OYENTES": "PLANS FOR LISTENERS", "PLANES PARA ARTISTAS": "PLANS FOR ARTISTS", "ACTIVO": "ACTIVE", "Hazte Premium": "Go Premium", "Elige el plan que va contigo y activa el cian de Zunzunify.": "Pick the plan that suits you and unlock Zunzunify cyan.", "Estás en el plan Gratis": "You're on the Free plan", "Plan Gratis": "Free plan", "Gratis": "Free", "Empieza a escuchar": "Start listening", "Música sin interrupciones": "Uninterrupted music", "La experiencia definitiva": "The ultimate experience", "Con anuncios": "With ads", "Sin anuncios": "No ads", "Sin modo offline": "No offline mode", "Calidad normal": "Normal quality", "Sin descargas": "No downloads", "Sin Canvas": "No Canvas", "Descargas ilimitadas": "Unlimited downloads", "Calidad media-alta": "Medium-high quality", "Calidad alta": "High quality", "Máxima calidad": "Maximum quality", "Descargas en calidad muy alta": "Very high quality downloads", "Canciones premium y pre-lanzamientos": "Premium songs and pre-releases", "Música y podcasts sin anuncios": "Music and podcasts with no ads", "5 cuentas individuales privadas": "5 private individual accounts", "Acceso a Canvas": "Canvas access", "Canvas": "Canvas", "MÁS POPULAR": "MOST POPULAR", "MEJOR VALOR": "BEST VALUE", "Duración:": "Duration:", "días": "days", "Pagar plan": "Pay plan", "Pagar y activar": "Pay & activate", "Elige cómo pagar": "Choose how to pay", "Monto a pagar": "Amount to pay", "Monto exacto": "Exact amount", "Monto en CUP": "Amount in CUP", "Tarjeta destino": "Destination card", "Tu tarjeta (últimos 4 dígitos)": "Your card (last 4 digits)", "Copiar dirección": "Copy address", "Enviar comprobante": "Send receipt", "Número de comprobante": "Receipt number", "Pega aquí el hash de la transacción": "Paste the transaction hash here", "Envía el monto exacto, luego pega el hash": "Send the exact amount, then paste the hash", "Subir captura": "Upload screenshot", "Subir captura (opcional)": "Upload screenshot (optional)", "Cambiar captura": "Change screenshot", "Pago PENDIENTE": "Payment PENDING", "Esperando la aprobación del administrador": "Waiting for admin approval", "Pago aprobado, plan activado": "Payment approved, plan activated", "Pago rechazado": "Payment rejected", "Plan activado": "Plan activated", "Tu plan venció": "Your plan has expired", "Panel de Artista": "Artist panel", "Panel Admin": "Admin panel", "Modo Admin": "Admin mode", "No hay pagos.": "No payments.", "Subir canción": "Upload song", "Canción subida": "Song uploaded", "Título de la canción": "Song title", "Escribe el título": "Enter the title", "Álbum (opcional)": "Album (optional)", "Género (Salsa, Son, Timba...)": "Genre (Salsa, Son, Timba...)", "Sube tu música y llega a toda Cuba.": "Upload your music and reach all of Cuba.", "Sube y mide tu música": "Upload and track your music", "Sube música con Artista Pro o Estrella": "Upload music with Artist Pro or Star", "No puedes subir canciones": "You can't upload songs", "Ganancias estimadas": "Estimated earnings", "Las estadísticas son de Artista Pro y Estrella.": "Stats are for Artist Pro and Star.", "Las reproducciones cuentan cuando se reproducen tus canciones en esta app.": "Plays count when your songs are played in this app.", "Artista Gratis": "Free Artist", "Artista Pro": "Artist Pro", "Artista Estrella": "Star Artist", "ARTISTA ESTRELLA": "STAR ARTIST", "ARTISTA Nº 1": "ARTIST #1", "Tu música está en portada": "Your music is on the cover", "Promoción en portada": "Cover promotion", "DESTACADO EN INICIO": "FEATURED ON HOME", "Novedades": "What's new", "Escúchalo ahora": "Listen now", "Estreno exclusivo de Premium Ultra": "Exclusive Premium Ultra premiere", "Tu resumen": "Your recap", "Tu resumen ZUNZUNIFY": "Your ZUNZUNIFY recap", "Todavía no hay resumen": "No recap yet", "Escucha algunas canciones y aquí verás tus favoritos.": "Listen to a few songs and you'll see your favorites here.", "MINUTOS ESCUCHADOS": "MINUTES LISTENED", "GÉNERO FAVORITO": "FAVORITE GENRE", "TUS CANCIONES TOP": "YOUR TOP SONGS", "Artistas más escuchados": "Most played artists", "Tus artistas, canciones y géneros favoritos": "Your favorite artists, songs and genres", "Tiempo aproximado en ZUNZUNIFY": "Approximate time on ZUNZUNIFY", "Orden alfabético": "Alphabetical order", "Orden original": "Original order", "Buscar en la lista": "Search in list", "Mantén pulsado un elemento para fijarlo arriba.": "Press and hold an item to pin it to the top.", "Playlist colaborativa": "Collaborative playlist", "Playlist compartida": "Shared playlist", "Playlist de ZUNZUNIFY": "ZUNZUNIFY playlist", "Canciones, artistas, álbumes y playlists compartidos por otros usuarios.": "Songs, artists, albums and playlists shared by other users.", "Tu plan vence": "Your plan expires", "Alta calidad": "High quality", "Offline": "Offline", "Beta": "Beta", "BETA": "BETA", "Ver": "View", "Perfil público": "Public profile", "Cerrar": "Close", "Guardar": "Save", "Editar": "Edit", "Eliminar": "Delete", "Siguiente": "Next", "Anterior": "Previous", "Café Cubano": "Cuban Coffee", "Orquídea": "Orchid", "Espresso profundo con caramelo, cobre y crema. Cálido, de sobremesa y con sabor a casa.": "Deep espresso with caramel, copper and cream. Warm, cozy and full of home.", "Ciruela oscura con orquídea, lila y rosa suave. Delicado, nocturno y lleno de brillo.": "Dark plum with orchid, lilac and soft pink. Delicate, nocturnal and full of shine.", "Desenfoque": "Blur", "Sin": "Off", "Suave": "Soft", "Medio": "Medium", "Fuerte": "Strong", "Cuánto se difuminan las superficies de cristal. Se aplica con los temas de cristal (todos menos Original).": "How much the glass surfaces are blurred. Applies to glass themes (all except Original).", "Para activar el desenfoque real instala expo-blur y vuelve a compilar la app.": "To enable real blur, install expo-blur and rebuild the app.", "Catálogo": "Catalog", "Subir": "Upload", "Subir música": "Upload music", "Completa tu perfil": "Complete your profile", "Foto de perfil": "Profile photo", "Tu primera canción": "Your first song", "Sube un archivo de audio": "Upload an audio file", "Letras en todas tus canciones": "Lyrics on all your songs", "Canvas en una canción": "Canvas on a song", "Un visual en bucle mientras suena": "A looping visual while it plays", "Oyentes por canción": "Listeners per song", "Se ve detrás de tu nombre": "Shows behind your name", "Ponle cara a tu música": "Put a face to your music", "Primero sube una canción": "Upload a song first", "Datos de la canción": "Song details", "Archivo de audio": "Audio file", "Extras (opcional)": "Extras (optional)", "Activar Canvas": "Turn on Canvas", "Género": "Genre", "Elige el archivo, ponle nombre y listo. La letra y el Canvas son opcionales.": "Pick the file, name it and you're done. Lyrics and Canvas are optional.", "Sube tu primera canción y aquí podrás ponerle letra, Canvas y ver cuánto suena.": "Upload your first song and you'll be able to add lyrics, Canvas and see how much it plays.", "Sin cambios": "No change", "Nuevo": "New", "Total": "Total", "Creando tu pedido…": "Creating your order…", "Envía el monto exacto a esta billetera": "Send the exact amount to this wallet", "Esperando tu pago…": "Waiting for your payment…", "Esperando tu pago": "Waiting for your payment", "Esperando la confirmación del pago": "Waiting for payment confirmation", "Pedido vencido": "Order expired", "Inicia sesión con tu cuenta Zunzunify": "Log in with your Zunzunify account", "Pago recibido": "Payment received"};
const EN_RULES = [
  [/^Tu plan (.+) está activo$/, 'Your $1 plan is active'], [/^Tu plan vence en (\d+) día\(s\)$/, 'Your plan expires in $1 day(s)'],
  [/^Pago pendiente \((.+)\)$/, 'Payment pending ($1)'], [/^Pago rechazado \((.+)\)$/, 'Payment rejected ($1)'], [/^Pagos \((\d+)\)$/, 'Payments ($1)'],
  [/^Plan (.+)$/, 'Plan $1'], [/^Lo mejor de (.+)$/, 'Best of $1'], [/^Radio de (.+)$/, '$1 Radio'], [/^Mira a (.+)$/, 'Check out $1'],
  [/^La música se detendrá en (\d+) min$/, 'Music will stop in $1 min'], [/^Playlist actualizada: \+(\d+) canciones$/, 'Playlist updated: +$1 songs'],
  [/^Compartir letra \((\d+)\)$/, 'Share lyrics ($1)'], [/^Continuar con (.+)$/, 'Continue with $1'],
  [/(\d+) canciones/g, '$1 songs'], [/(\d+) canción\b/g, '$1 song'], [/ días\b/g, ' days'], [/ día\b/g, ' day'], [/(\d+) minutos/g, '$1 minutes'],
  [/· vence /g, '· expires '], [/seguidores/g, 'followers'], [/^Playlist ·/, 'Playlist ·'], [/^Álbum ·/, 'Album ·'], [/^Canción ·/, 'Song ·'],
];
const trS = x => {
  if (LANG !== 'en' || typeof x !== 'string' || !x) return x;
  const m = x.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const core = m[2];
  if (!core) return x;
  if (EN[core] !== undefined) return m[1] + EN[core] + m[3];
  let o = core;
  for (const [re, to] of EN_RULES) o = o.replace(re, to);
  return o === core ? x : m[1] + o + m[3];
};
const Text = ({ children, ...p }) => React.createElement(RNText, { maxFontSizeMultiplier: 1.25, ...p }, ...(Array.isArray(children) ? children.map(trS) : [trS(children)]));
const TextInput = React.forwardRef(({ placeholder, ...p }, ref) => <RNTextInput ref={ref} placeholder={trS(placeholder)} maxFontSizeMultiplier={1.25} {...p} />);

// Tema: gratis = colores del zunzún (verde esmeralda + morado); con plan de oyente de pago se activa el cian
const THEMES = {
  free: { bg: '#0A1410', card: '#15241D', p1: '#22E58A', p2: '#2BC4A8', pu: '#B466FF', g: '#A5BBB0', rgb: '34,229,138', gr: ['#22E58A', '#9B5CFF'] },
  paid: { bg: '#07181F', card: '#122A33', p1: '#00E5FF', p2: '#00B4D8', pu: '#9D5CFF', g: '#9DB8C0', rgb: '0,229,255', gr: ['#00E5FF', '#8A5CFF'] },
};
const C = { ...THEMES.free, w: '#FFFFFF', fill: THEMES.free.bg, glass: THEMES.free.card, glassBd: 'rgba(255,255,255,0.07)', bar: THEMES.free.card, fade: THEMES.free.bg, skin: 'none', blur: 0 };
const GR = [C.gr[0], C.gr[1]];
// Temas de interfaz (skins): se aplican encima del color del plan
const SKINKEY = 'zz_skin';
let SKIN = 'none';
const SKIN_LIST = [
  { k: 'none', n: 'Original', d: 'Los colores de tu plan: verde y morado, o cian si tienes un plan de pago.' },
  { k: 'tinted', n: 'Liquid Glass Tintado', d: 'Cristal líquido teñido con el color de tu plan: superficies translúcidas, bordes de luz y un fondo de color vivo.' },
  { k: 'clear', n: 'Liquid Glass Oscuro', d: 'Cristal transparente sobre negro profundo, con contornos finos que siguen los colores de la app.' },
  { k: 'sunset', n: 'Atardecer del Malecón', d: 'Cristal cálido en coral, rosa y ámbar sobre un cielo de ciudad al caer la tarde. Cercano y acogedor.' },
  { k: 'sapphire', n: 'Zafiro y Oro', d: 'Azul zafiro profundo con detalles dorados y cristal frío. Elegante, de aire clásico y lujoso.' },
  { k: 'cafe', n: 'Café Cubano', d: 'Espresso profundo con caramelo, cobre y crema. Cálido, de sobremesa y con sabor a casa.' },
  { k: 'orchid', n: 'Orquídea', d: 'Ciruela oscura con orquídea, lila y rosa suave. Delicado, nocturno y lleno de brillo.' },
  { k: 'aurora', n: 'Aurora Noir', d: 'Grafito mate con auroras en movimiento y acentos menta y violeta. Sobrio, elegante y premium.' },
];
const SKIN_FX = {
  tinted: (b, paid) => ({ bg: paid ? '#052330' : '#07221A', card: paid ? '#0E3544' : '#0F3328', bar: paid ? 'rgba(6,38,52,0.88)' : 'rgba(8,40,30,0.88)', fill: 'transparent', glass: `rgba(${b.rgb},0.15)`, glassBd: 'rgba(255,255,255,0.28)', fade: 'rgba(0,0,0,0)', g: '#B9D6CD', blur: 45 }),
  clear: b => ({ bg: '#040506', card: '#0C0E11', bar: 'rgba(7,9,11,0.92)', fill: 'transparent', glass: 'rgba(255,255,255,0.04)', glassBd: `rgba(${b.rgb},0.5)`, fade: 'rgba(0,0,0,0)', g: '#8E9FA5', blur: 30 }),
  cafe: () => ({ p1: '#F2B15C', p2: '#D9803F', pu: '#F7E2BD', rgb: '242,177,92', gr: ['#F2B15C', '#C8643B'], bg: '#110B07', card: '#241711', bar: 'rgba(30,19,12,0.9)', fill: 'transparent', glass: 'rgba(242,177,92,0.10)', glassBd: 'rgba(247,226,189,0.26)', fade: 'rgba(0,0,0,0)', g: '#CDB8A3', blur: 40 }),
  orchid: () => ({ p1: '#F27AD8', p2: '#9A6BFF', pu: '#FFC2EE', rgb: '242,122,216', gr: ['#F27AD8', '#9A6BFF'], bg: '#0F0817', card: '#201131', bar: 'rgba(26,13,41,0.9)', fill: 'transparent', glass: 'rgba(242,122,216,0.10)', glassBd: 'rgba(255,194,238,0.26)', fade: 'rgba(0,0,0,0)', g: '#BFA9D6', blur: 42 }),
  aurora: () => ({ p1: '#8EF0D8', p2: '#6C8CFF', pu: '#C084FC', rgb: '142,240,216', gr: ['#8EF0D8', '#C084FC'], bg: '#07080E', card: '#12131C', bar: 'rgba(14,15,24,0.94)', fill: 'transparent', glass: 'rgba(255,255,255,0.055)', glassBd: 'rgba(255,255,255,0.11)', fade: 'rgba(0,0,0,0)', g: '#A4A9BE', blur: 38 }),
  sunset: () => ({ p1: '#FF8A5C', p2: '#FF5D8F', pu: '#FFC857', rgb: '255,138,92', gr: ['#FF8A5C', '#FF4F8B'], bg: '#150A10', card: '#2A141E', bar: 'rgba(32,13,22,0.9)', fill: 'transparent', glass: 'rgba(255,138,92,0.12)', glassBd: 'rgba(255,200,170,0.30)', fade: 'rgba(0,0,0,0)', g: '#DDBDB4', blur: 42 }),
  sapphire: () => ({ p1: '#F5C451', p2: '#4F8BFF', pu: '#7AA2FF', rgb: '245,196,81', gr: ['#F5C451', '#4F8BFF'], bg: '#060A1A', card: '#0F1730', bar: 'rgba(10,16,38,0.92)', fill: 'transparent', glass: 'rgba(79,139,255,0.10)', glassBd: 'rgba(245,196,81,0.34)', fade: 'rgba(0,0,0,0)', g: '#A2B2D6', blur: 36 }),
};
const BLURKEY = 'zz_blur';
let BLURLVL = 2; // 0 sin desenfoque, 1 suave, 2 medio, 3 fuerte
const BLUR_MUL = [0, 0.6, 1, 1.6];
const setBlurLvl = n => { BLURLVL = n; AsyncStorage.setItem(BLURKEY, String(n)).catch(() => {}); langSubs.forEach(f => f()); };
const setSkin = k => { SKIN = k; AsyncStorage.setItem(SKINKEY, k).catch(() => {}); langSubs.forEach(f => f()); };
let THEME_ON = null;
const applyTheme = paid => {
  const k = (paid ? 'paid' : 'free') + ':' + SKIN + ':' + BLURLVL;
  if (THEME_ON === k) return;
  THEME_ON = k;
  const b = THEMES[paid ? 'paid' : 'free'];
  Object.assign(C, b, { fill: b.bg, glass: b.card, glassBd: 'rgba(255,255,255,0.07)', bar: b.card, fade: b.bg, skin: SKIN, blur: 0 });
  if (SKIN !== 'none' && SKIN_FX[SKIN]) Object.assign(C, SKIN_FX[SKIN](b, paid));
  C.blur = Math.min(100, Math.round((C.blur || 0) * BLUR_MUL[BLURLVL]));
  GR[0] = C.gr[0]; GR[1] = C.gr[1];
  st = mkSt();
};
// ===== Adaptación a cualquier pantalla (Android, iPhone, tablet, iPad) =====
let SAC = null;
try { SAC = require('react-native-safe-area-context'); } catch (e) {}   // opcional: da el área segura real (notch, isla, barra de gestos)
const MAXW = 640; // ancho máximo de la columna: en tablet / iPad la app queda centrada y no se estira
let TOP = 30;
let BOT = 10;
const calcInsets = () => {
  const m = SAC && SAC.initialWindowMetrics;
  const ins = m && m.insets ? m.insets : null;
  const { width: w, height: h } = Dimensions.get('window');
  const notch = Platform.OS === 'ios' && !Platform.isPad && Math.max(w, h) >= 812;
  TOP = ins ? ins.top + 8 : Platform.OS === 'ios' ? (notch ? 54 : 30) : (RS.currentHeight || 28) + 8;
  BOT = ins ? Math.max(10, ins.bottom) : (notch ? 24 : 10);
};
calcInsets();
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fmtN = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' mil' : String(n));
// Calidad estilo Spotify: el artista sube UNA vez en 320 kbps y la app sirve la versión que toca según el plan
// Gratis: 128 fijo, sin descarga · Premium (y VIP): 256 · Ultra, Familiar, Artista Pro y Estrella: 320
const KBS = [128, 256, 320];
const QN = { 128: 'Normal', 256: 'Alta', 320: 'Muy alta' };
const mb = (d, q) => ((d * q) / 8 / 1024).toFixed(1);
const planKb = (plan, aplan) => (['a_pro', 'a_star'].includes(aplan) || ['ultra', 'fam'].includes(plan) ? 320 : ['vip', 'prem'].includes(plan) ? 256 : 128);
const normQ = q => (typeof q === 'number' ? q : { high: 320, mid: 256 }[q] || 128);

const DEMO_LY = {
  15: [
    { t: 6, l: 'Sale el sol sobre el Malecón' }, { t: 16, l: 'y la ciudad despierta con su son' },
    { t: 27, l: 'el mar le canta a la ciudad' }, { t: 38, l: 'una vieja canción de libertad' },
    { t: 50, l: 'Caminando entre la brisa y la sal' }, { t: 61, l: 'se me olvida cualquier pena mortal' },
    { t: 72, l: 'Habana mía, déjame cantar' }, { t: 84, l: 'que contigo no hay nada que temer' },
  ],
};
const S = [
  ['La Vida Es Un Carnaval', 'Celia Cruz', 'Salsa', 277, '#FF6B9D'], ['Chan Chan', 'Buena Vista Social Club', 'Son', 256, '#C9A227'],
  ['Bailando', 'Gente de Zona', 'Reguetón cubano', 246, '#2EC4B6'], ['Nuevo Día', 'Descemer Bueno', 'Fusión', 230, '#7B5CFF'],
  ['La Fiesta', "Habana D'Primera", 'Timba', 285, '#FF8A3D'], ['Sandunguera', 'Los Van Van', 'Timba', 312, '#E63946'],
  ['Soy Todo', 'Los Van Van', 'Songo', 298, '#F4A261'], ['Dos Gardenias', 'Ibrahim Ferrer', 'Bolero', 215, '#9D4EDD'],
  ['Veinte Años', 'Omara Portuondo', 'Bolero', 205, '#EF476F'], ['Ojalá', 'Silvio Rodríguez', 'Trova', 262, '#4CC9F0'],
  ['Yolanda', 'Pablo Milanés', 'Trova', 240, '#06D6A0'], ['Bonito y Sabroso', 'Benny Moré', 'Son', 190, '#FFB703'],
  ['537 C.U.B.A.', 'Orishas', 'Hip hop cubano', 255, '#8338EC'], ['Mambo Influenciado', 'Chucho Valdés', 'Jazz cubano', 330, '#3A86FF'],
  ['El Temba', 'Charanga Habanera', 'Reparto', 270, '#FF006E'],
  ['Malecón al Amanecer', 'Orquesta Malecón', 'Timba', 258, '#FFD166'], ['Última Rumba', 'Orquesta Malecón', 'Rumba', 231, '#F0B429'],
].map(([t, a, g, d, c], id) => ({ id, t, a, g, d, c, url: null, ult: id >= 15, lyrics: DEMO_LY[id] }));
const GEN = ['Salsa', 'Son', 'Timba', 'Reparto', 'Reguetón cubano', 'Trova', 'Bolero', 'Rumba', 'Jazz cubano'];
const INFO = {
  'Celia Cruz': { f: 12400000, bio: 'Nacida en La Habana en 1925, conocida como "La Reina de la Salsa". Su voz y su grito de "¡Azúcar!" llevaron la música cubana por todo el mundo. Falleció en 2003.' },
  'Gente de Zona': { f: 3200000, bio: 'Dúo cubano de reguetón y música urbana formado en La Habana en el año 2000 por Alexander Delgado y Randy Malcom. Fusionan ritmos cubanos con sonidos modernos.' },
  'Buena Vista Social Club': { f: 2800000, bio: 'Grupo de veteranos músicos cubanos reunido para el álbum de 1997 producido por Ry Cooder. Revivió el son, el bolero y la trova a nivel mundial.' },
};
const PL = [
  { n: 'Fiesta en La Habana', c: ['#FF6B9D', '#7B5CFF'], f: s => ['Salsa', 'Timba', 'Reparto', 'Songo'].includes(s.g) },
  { n: 'Boleros y Trova', c: ['#9D4EDD', '#4CC9F0'], f: s => ['Bolero', 'Trova'].includes(s.g) },
  { n: 'Cuba Urbana', c: ['#2EC4B6', '#8338EC'], f: s => /Regue|Hip|Fusi/.test(s.g) },
  { n: 'Clásicos del Son', c: ['#C9A227', '#E63946'], f: s => s.g === 'Son' },
];
const PLANS = [
  { id: 'free', n: 'Gratis', cup: 0, usdt: 0, k: 'u', days: 0, f: [['Con anuncios', 1], ['Sin modo offline', 0], ['Audio 128 kbps', 1], ['Sin descargas', 0], ['Sin Canvas', 0]] },
  { id: 'vip', n: 'VIP', cup: 400, usdt: 2, k: 'u', days: 30, f: [['Sin anuncios', 1], ['Descargas ilimitadas', 1], ['Audio hasta 256 kbps', 1], ['Modo offline', 1], ['Sin Canvas', 0]] },
  { id: 'prem', n: 'Premium', cup: 900, usdt: 3.99, k: 'u', days: 45, tag: 'MÁS POPULAR', f: [['Audio hasta 256 kbps', 1], ['Descargas ilimitadas', 1], ['Sin anuncios', 1], ['Modo offline', 1]] },
  { id: 'ultra', n: 'Premium Ultra', cup: 1250, usdt: 5, k: 'u', days: 60, tag: 'ULTRA', f: [['Canvas', 1], ['Sin anuncios', 1], ['Descargas hasta 320 kbps', 1], ['Modo offline', 1], ['Canciones premium y pre-lanzamientos', 1], ['Insignia de usuario ULTRA', 1]] },
  { id: 'fam', n: 'Familiar', cup: 2000, usdt: 8, k: 'u', days: 120, tag: 'MEJOR VALOR', f: [['Música y podcasts sin anuncios', 1], ['5 cuentas individuales privadas', 1], ['Audio hasta 320 kbps', 1], ['Descargas ilimitadas', 1], ['Modo offline', 1], ['Acceso a Canvas', 1]] },
  { id: 'a_basic', n: 'Artista Gratis', cup: 0, usdt: 0, k: 'a', f: [['No puedes subir canciones', 0], ['Sube música con Artista Pro o Estrella', 0]] },
  { id: 'a_pro', n: 'Artista Pro', cup: 500, usdt: 4, k: 'a', f: ['Canciones ilimitadas', 'Estadísticas', 'Insignia de verificado (+10 mil seguidores)', 'Insignia dorada (+50 mil seguidores)'] },
  { id: 'a_star', n: 'Artista Estrella', cup: 1500, usdt: 5, k: 'a', f: ['Todo lo del Pro', 'Promoción en portada', 'Insignia de verificado (+10 mil seguidores)', 'Insignia dorada (+50 mil seguidores)'] },
];
const GOLD = ['#F8E7A6', '#D9AE3F', '#9A7413'];
const PM = Object.fromEntries(PLANS.map(p => [p.id, p]));
const METHODS = [
  { id: 'trc20', n: 'USDT · TRC20 (TRON)', tag: 'Recomendado para Cuba', ic: 'flash', crypto: true, coin: 'USDT', net: 'TRON (TRC20)' },
  { id: 'bep20', n: 'USDT · BEP20 (BNB)', ic: 'logo-bitcoin', crypto: true, coin: 'USDT', net: 'BNB Smart Chain (BEP20)' },
  { id: 'btc', n: 'Bitcoin (BTC)', ic: 'logo-bitcoin', crypto: true, coin: 'BTC', net: 'Bitcoin' },
  { id: 'ltc', n: 'Litecoin (LTC)', ic: 'logo-bitcoin', crypto: true, coin: 'LTC', net: 'Litecoin' },
  { id: 'tm', n: 'Transfermóvil (CUP)', ic: 'phone-portrait', crypto: false },
];

// ===== Sistema de íconos propio (trazo redondeado, cuadrícula 24): reemplaza a Ionicons donde hay diseño; el resto cae a Ionicons =====
const IS = { fill: 'none', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };
const sk = (c, d) => <Path d={d} stroke={c} {...IS} />;
const fl = (c, d) => <Path d={d} fill={c} />;
const HEART = 'M12 20.6 C5.4 15.6 2.6 12.4 2.6 8.8 C2.6 6 4.8 3.9 7.5 3.9 C9.4 3.9 11 4.9 12 6.5 C13 4.9 14.6 3.9 16.5 3.9 C19.2 3.9 21.4 6 21.4 8.8 C21.4 12.4 18.6 15.6 12 20.6 Z';
const SHARE = 'M12 14.8 V3.8 M8.3 7.4 L12 3.7 L15.7 7.4 M8.4 10.2 H7 A1.8 1.8 0 0 0 5.2 12 V18.6 A1.8 1.8 0 0 0 7 20.4 H17 A1.8 1.8 0 0 0 18.8 18.6 V12 A1.8 1.8 0 0 0 17 10.2 H15.6';
const GEM = 'M7 4 H17 L21.6 9.4 L12 20.6 L2.4 9.4 Z';
const ICONS = {
  // Planes de artista (se ve hasta comprar uno): casa con una nota musical
  'artist-plans': c => <><Path d="M3 11.4 L12 3.8 L21 11.4" stroke={c} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" /><Path d="M5.6 9.8 V19 A1.5 1.5 0 0 0 7.1 20.5 H16.9 A1.5 1.5 0 0 0 18.4 19 V9.8" stroke={c} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" /><Path d="M13.2 11.8 V16.2 M13.2 11.8 Q15.2 12.3 15.2 14" stroke={c} strokeWidth="1.6" strokeLinecap="round" fill="none" /><Ellipse cx="11.7" cy="16.4" rx="1.7" ry="1.3" fill={c} /></>,
  // Estudio de artista: tres anillos concéntricos con una nota musical al centro
  studio: c => <><Circle cx="12" cy="12" r="10.6" stroke={c} strokeWidth="1.3" fill="none" strokeOpacity="0.5" /><Circle cx="12" cy="12" r="8" stroke={c} strokeWidth="1.3" fill="none" strokeOpacity="0.75" /><Circle cx="12" cy="12" r="5.4" stroke={c} strokeWidth="1.3" fill="none" /><Path d="M13.3 9 V13.4 M13.3 9 Q15 9.5 15 11" stroke={c} strokeWidth="1.2" strokeLinecap="round" fill="none" /><Ellipse cx="11.9" cy="13.7" rx="1.5" ry="1.15" fill={c} /></>,
  play: c => fl(c, 'M6.2 5.7 V18.3 A1.1 1.1 0 0 0 7.9 19.23 L18 12.93 A1.1 1.1 0 0 0 18 11.07 L7.9 4.77 A1.1 1.1 0 0 0 6.2 5.7 Z'),
  pause: c => <><Rect x="6.2" y="4.8" width="4" height="14.4" rx="1.5" fill={c} /><Rect x="13.8" y="4.8" width="4" height="14.4" rx="1.5" fill={c} /></>,
  'play-skip-forward': c => <>{fl(c, 'M5.2 6.3 V17.7 A1 1 0 0 0 6.75 18.53 L14.65 12.83 A1 1 0 0 0 14.65 11.17 L6.75 5.47 A1 1 0 0 0 5.2 6.3 Z')}<Rect x="16.6" y="5.4" width="2.6" height="13.2" rx="1.3" fill={c} /></>,
  'play-skip-back': c => <>{fl(c, 'M18.8 6.3 V17.7 A1 1 0 0 1 17.25 18.53 L9.35 12.83 A1 1 0 0 1 9.35 11.17 L17.25 5.47 A1 1 0 0 1 18.8 6.3 Z')}<Rect x="4.8" y="5.4" width="2.6" height="13.2" rx="1.3" fill={c} /></>,
  shuffle: c => <>{sk(c, 'M3.5 7.2 H6.6 C8.6 7.2 9.7 8.2 10.8 9.9 L13.2 14.1 C14.3 15.8 15.4 16.8 17.4 16.8 H20.4')}{sk(c, 'M17.8 14 L20.6 16.8 L17.8 19.6')}{sk(c, 'M3.5 16.8 H6.6 C7.9 16.8 8.9 16.3 9.7 15.4')}{sk(c, 'M13.6 8.6 C14.5 7.6 15.7 7.2 17.1 7.2 H20.4')}{sk(c, 'M17.8 4.4 L20.6 7.2 L17.8 10')}</>,
  repeat: c => <>{sk(c, 'M4 11.2 V10 A3.6 3.6 0 0 1 7.6 6.4 H19.6')}{sk(c, 'M16.6 3.4 L19.8 6.4 L16.6 9.4')}{sk(c, 'M20 12.8 V14 A3.6 3.6 0 0 1 16.4 17.6 H4.4')}{sk(c, 'M7.4 14.6 L4.2 17.6 L7.4 20.6')}</>,
  heart: c => fl(c, HEART),
  'heart-outline': c => <Path d={HEART} stroke={c} {...IS} />,
  'chevron-down': c => sk(c, 'M6 9.5 L12 15.5 L18 9.5'),
  'chevron-up': c => sk(c, 'M6 14.5 L12 8.5 L18 14.5'),
  'chevron-forward': c => sk(c, 'M9.5 6 L15.5 12 L9.5 18'),
  'chevron-back': c => sk(c, 'M14.5 6 L8.5 12 L14.5 18'),
  'arrow-back': c => sk(c, 'M19.5 12 H5 M11 5.8 L4.8 12 L11 18.2'),
  'arrow-forward': c => sk(c, 'M4.5 12 H19 M13 5.8 L19.2 12 L13 18.2'),
  'arrow-down': c => sk(c, 'M12 4.5 V19 M5.8 13 L12 19.2 L18.2 13'),
  close: c => sk(c, 'M6 6 L18 18 M18 6 L6 18'),
  add: c => sk(c, 'M12 5 V19 M5 12 H19'),
  checkmark: c => sk(c, 'M5 12.8 L9.6 17.4 L19 7.4'),
  search: c => <><Circle cx="10.6" cy="10.6" r="6.3" stroke={c} {...IS} />{sk(c, 'M15.4 15.4 L20 20')}</>,
  'search-outline': c => <><Circle cx="10.6" cy="10.6" r="6.3" stroke={c} {...IS} />{sk(c, 'M15.4 15.4 L20 20')}</>,
  'ellipsis-horizontal': c => <><Circle cx="5.5" cy="12" r="1.8" fill={c} /><Circle cx="12" cy="12" r="1.8" fill={c} /><Circle cx="18.5" cy="12" r="1.8" fill={c} /></>,
  'ellipsis-vertical': c => <><Circle cx="12" cy="5.5" r="1.8" fill={c} /><Circle cx="12" cy="12" r="1.8" fill={c} /><Circle cx="12" cy="18.5" r="1.8" fill={c} /></>,
  'share-outline': c => sk(c, SHARE),
  'share-social-outline': c => sk(c, SHARE),
  'time-outline': c => <><Circle cx="12" cy="12" r="8.6" stroke={c} {...IS} />{sk(c, 'M12 7.4 V12 L15.2 14')}</>,
  time: c => <><Circle cx="12" cy="12" r="8.6" stroke={c} {...IS} />{sk(c, 'M12 7.4 V12 L15.2 14')}</>,
  list: c => <>{sk(c, 'M9.6 6.6 H20 M9.6 12 H20 M9.6 17.4 H20')}<Circle cx="4.9" cy="6.6" r="1.2" fill={c} /><Circle cx="4.9" cy="12" r="1.2" fill={c} /><Circle cx="4.9" cy="17.4" r="1.2" fill={c} /></>,
  'arrow-down-circle-outline': c => <><Circle cx="12" cy="12" r="8.8" stroke={c} {...IS} />{sk(c, 'M12 7.8 V15.8 M8.6 12.6 L12 16 L15.4 12.6')}</>,
  'arrow-down-circle': c => <><Circle cx="12" cy="12" r="9.4" fill={c} />{sk(C.bg, 'M12 7.8 V15.8 M8.6 12.6 L12 16 L15.4 12.6')}</>,
  'download-outline': c => sk(c, 'M12 4 V15 M7.8 11 L12 15.2 L16.2 11 M5 19.4 H19'),
  bluetooth: c => sk(c, 'M7 7.6 L17 16.4 L12 20.8 V3.2 L17 7.6 L7 16.4'),
  'bluetooth-outline': c => sk(c, 'M7 7.6 L17 16.4 L12 20.8 V3.2 L17 7.6 L7 16.4'),
  'musical-notes': c => <>{sk(c, 'M9 17.6 V6.4 L19 4.2 V15.4')}<Circle cx="6.6" cy="17.8" r="2.6" fill={c} /><Circle cx="16.6" cy="15.6" r="2.6" fill={c} /></>,
  'musical-note': c => <>{sk(c, 'M10 17.4 V4.6 C10 4.6 12 7.8 16.8 8.4')}<Circle cx="7.4" cy="17.6" r="2.7" fill={c} /></>,
  diamond: c => <>{fl(c, GEM)}<Path d="M2.4 9.4 H21.6 M9.4 9.4 L12 20.6 L14.6 9.4" stroke={C.bg} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" fill="none" /></>,
  'diamond-outline': c => <>{sk(c, GEM)}{sk(c, 'M2.4 9.4 H21.6 M9.2 4 L7.4 9.4 L12 20.6 L16.6 9.4 L14.8 4')}</>,
};

// ===== Set de íconos PRO v2 (cuadrícula 24, trazo 1.8 redondeado, estados activos rellenos, sin dependencia de Ionicons) =====
const sw = (c, d, w) => <Path d={d} stroke={c} fill="none" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />;
const rr = (c, x, y, w, h, r) => <Rect x={x} y={y} width={w} height={h} rx={r} stroke={c} {...IS} />;
const BELL = 'M5.8 17 C6.9 16 7 14.6 7 11 A5 5 0 0 1 17 11 C17 14.6 17.1 16 18.2 17 Z';
const EYE = 'M2.6 12 C4.6 7.8 8 5.8 12 5.8 C16 5.8 19.4 7.8 21.4 12 C19.4 16.2 16 18.2 12 18.2 C8 18.2 4.6 16.2 2.6 12 Z';
const STAR = 'M12 3.4 L14.5 8.6 L20.2 9.4 L16.1 13.4 L17.1 19.1 L12 16.4 L6.9 19.1 L7.9 13.4 L3.8 9.4 L9.5 8.6 Z';
const BOLT = 'M13.4 2.8 L5.2 13.4 H11 L10.2 21.2 L18.8 10.2 H12.9 Z';
Object.assign(ICONS, {
  'repeat-one': c => <>{sk(c, 'M4 11.2 V10 A3.6 3.6 0 0 1 7.6 6.4 H19.6')}{sk(c, 'M16.6 3.4 L19.8 6.4 L16.6 9.4')}{sk(c, 'M20 12.8 V14 A3.6 3.6 0 0 1 16.4 17.6 H4.4')}{sk(c, 'M7.4 14.6 L4.2 17.6 L7.4 20.6')}{sw(c, 'M10.8 10.6 L12.4 9.5 V14.7', 1.7)}</>,
  'play-forward': c => <><Path d="M4 6.4 V17.6 L11.6 12 Z" fill={c} stroke={c} strokeWidth={1.6} strokeLinejoin="round" /><Path d="M12.4 6.4 V17.6 L20 12 Z" fill={c} stroke={c} strokeWidth={1.6} strokeLinejoin="round" /></>,
  person: c => <><Circle cx="12" cy="8" r="4" fill={c} /><Path d="M4.4 20.4 C4.4 16 7.6 13.4 12 13.4 C16.4 13.4 19.6 16 19.6 20.4 Z" fill={c} stroke={c} strokeWidth={1.4} strokeLinejoin="round" /></>,
  'person-outline': c => <><Circle cx="12" cy="8" r="3.8" stroke={c} {...IS} />{sk(c, 'M4.6 20 C4.6 15.9 7.9 13.6 12 13.6 C16.1 13.6 19.4 15.9 19.4 20')}</>,
  people: c => <><Circle cx="9" cy="8.2" r="3.3" fill={c} /><Path d="M2.8 19.8 C2.8 16.2 5.5 14 9 14 C12.5 14 15.2 16.2 15.2 19.8 Z" fill={c} stroke={c} strokeWidth={1.2} strokeLinejoin="round" /><Circle cx="17.2" cy="9" r="2.5" fill={c} /><Path d="M16.4 14.2 C19.2 14.2 21.2 16 21.2 19 H17.2 C17.2 17 16.9 15.4 16.4 14.2 Z" fill={c} /></>,
  'people-outline': c => <><Circle cx="9" cy="8.2" r="3.2" stroke={c} {...IS} />{sk(c, 'M3.2 19.6 C3.2 16.2 5.8 14 9 14 C12.2 14 14.8 16.2 14.8 19.6')}<Circle cx="17" cy="9.2" r="2.5" stroke={c} {...IS} />{sk(c, 'M16.4 14.2 C19 14.2 20.8 16 20.8 18.8')}</>,
  'settings-outline': c => <>{sk(c, 'M4 7 H6.7 M11.3 7 H20 M4 17 H12.7 M17.3 17 H20')}<Circle cx="9" cy="7" r="2.3" stroke={c} {...IS} /><Circle cx="15" cy="17" r="2.3" stroke={c} {...IS} /></>,
  'options-outline': c => <>{sk(c, 'M4 7 H12.7 M17.3 7 H20 M4 17 H6.7 M11.3 17 H20')}<Circle cx="15" cy="7" r="2.3" stroke={c} {...IS} /><Circle cx="9" cy="17" r="2.3" stroke={c} {...IS} /></>,
  'notifications-outline': c => <>{sk(c, BELL)}{sk(c, 'M10.2 20.2 A2 2 0 0 0 13.8 20.2')}{sk(c, 'M12 3.4 V4.4')}</>,
  notifications: c => <><Path d={BELL} fill={c} stroke={c} strokeWidth={1.4} strokeLinejoin="round" />{sk(c, 'M10.2 20.2 A2 2 0 0 0 13.8 20.2')}</>,
  'trash-outline': c => sk(c, 'M4.5 6.8 H19.5 M9.4 6.8 V4.8 A1 1 0 0 1 10.4 3.8 H13.6 A1 1 0 0 1 14.6 4.8 V6.8 M6.6 6.8 L7.4 19 A1.8 1.8 0 0 0 9.2 20.6 H14.8 A1.8 1.8 0 0 0 16.6 19 L17.4 6.8 M10.2 10.8 V16.4 M13.8 10.8 V16.4'),
  star: c => <Path d={STAR} fill={c} stroke={c} strokeWidth={1.6} strokeLinejoin="round" />,
  'star-outline': c => sk(c, STAR),
  flash: c => <Path d={BOLT} fill={c} stroke={c} strokeWidth={1.4} strokeLinejoin="round" />,
  'information-circle-outline': c => <><Circle cx="12" cy="12" r="8.8" stroke={c} {...IS} />{sk(c, 'M12 11 V16.2')}<Circle cx="12" cy="7.9" r="1.15" fill={c} /></>,
  'eye-outline': c => <>{sk(c, EYE)}<Circle cx="12" cy="12" r="2.9" stroke={c} {...IS} /></>,
  'eye-off-outline': c => <>{sk(c, EYE)}<Circle cx="12" cy="12" r="2.9" stroke={c} {...IS} />{sk(c, 'M4 4 L20 20')}</>,
  checkbox: c => <><Rect x="3.4" y="3.4" width="17.2" height="17.2" rx="5" fill={c} />{sw(C.bg, 'M8 12.4 L10.9 15.3 L16.2 9.1', 2.1)}</>,
  'square-outline': c => rr(c, 3.8, 3.8, 16.4, 16.4, 4.8),
  'checkmark-circle': c => <><Circle cx="12" cy="12" r="9.4" fill={c} />{sw(C.bg, 'M7.8 12.4 L10.9 15.4 L16.4 9.2', 2.1)}</>,
  'close-circle': c => <><Circle cx="12" cy="12" r="9.4" fill={c} />{sw(C.bg, 'M9 9 L15 15 M15 9 L9 15', 2.1)}</>,
  'add-circle-outline': c => <><Circle cx="12" cy="12" r="8.8" stroke={c} {...IS} />{sk(c, 'M12 8 V16 M8 12 H16')}</>,
  'remove-circle-outline': c => <><Circle cx="12" cy="12" r="8.8" stroke={c} {...IS} />{sk(c, 'M8 12 H16')}</>,
  'mic-outline': c => <>{rr(c, 9, 3.4, 6, 11.2, 3)}{sk(c, 'M5.6 11.4 A6.4 6.4 0 0 0 18.4 11.4 M12 17.8 V20.8')}</>,
  'radio-outline': c => <><Circle cx="12" cy="12" r="2" fill={c} />{sk(c, 'M8.2 8.2 A5.4 5.4 0 0 0 8.2 15.8 M15.8 8.2 A5.4 5.4 0 0 1 15.8 15.8 M5.4 5.4 A9.4 9.4 0 0 0 5.4 18.6 M18.6 5.4 A9.4 9.4 0 0 1 18.6 18.6')}</>,
  'disc-outline': c => <><Circle cx="12" cy="12" r="8.8" stroke={c} {...IS} /><Circle cx="12" cy="12" r="2.5" stroke={c} {...IS} /></>,
  'ellipse-outline': c => <Circle cx="12" cy="12" r="8.4" stroke={c} {...IS} />,
  'cloud-offline-outline': c => <>{sk(c, 'M7.2 18.4 H17 A3.8 3.8 0 0 0 17.9 10.9 A5.6 5.6 0 0 0 7.2 9.4 A4.5 4.5 0 0 0 7.2 18.4 Z')}{sk(c, 'M4 4 L20 20')}</>,
  'shield-checkmark-outline': c => <>{sk(c, 'M12 3.2 L19.6 6 V11.6 C19.6 16 16.6 19.2 12 20.8 C7.4 19.2 4.4 16 4.4 11.6 V6 Z')}{sk(c, 'M8.8 12 L11.2 14.4 L15.4 9.8')}</>,
  sparkles: c => <><Path d={SPARK} fill={c} transform="translate(1.5 5) scale(0.68)" /><Path d={SPARK} fill={c} transform="translate(14 1.5) scale(0.3)" /><Path d={SPARK} fill={c} transform="translate(15 14.5) scale(0.36)" /></>,
  'stats-chart': c => <><Rect x="4" y="12" width="3.8" height="8" rx="1.3" fill={c} /><Rect x="10.1" y="4" width="3.8" height="16" rx="1.3" fill={c} /><Rect x="16.2" y="8.4" width="3.8" height="11.6" rx="1.3" fill={c} /></>,
  'infinite-outline': c => sk(c, 'M12 12 C10 9 8.4 8 6.6 8 A4 4 0 0 0 6.6 16 C8.4 16 10 15 12 12 C14 9 15.6 8 17.4 8 A4 4 0 0 1 17.4 16 C15.6 16 14 15 12 12'),
  'cellular-outline': c => sw(c, 'M5 19 V15 M10 19 V11 M15 19 V7.5 M20 19 V4', 2.3),
  'phone-portrait': c => <>{rr(c, 6.4, 2.8, 11.2, 18.4, 3)}{sk(c, 'M10.6 17.8 H13.4')}</>,
  'partly-sunny': c => <>{sk(c, 'M9 2.8 V4 M3 9 H4.2 M4.8 4.8 L5.7 5.7 M13.2 4.8 L12.3 5.7')}<Circle cx="9" cy="9" r="3" stroke={c} {...IS} />{sk(c, 'M8.6 20 H17 A3.4 3.4 0 0 0 17.4 13.2 A5 5 0 0 0 8 14.4 A2.9 2.9 0 0 0 8.6 20 Z')}</>,
  'logo-bitcoin': c => <><Circle cx="12" cy="12" r="9" stroke={c} {...IS} />{sw(c, 'M9.4 7.4 V16.6 M9.4 7.4 H13 A2.1 2.1 0 0 1 13 11.6 H9.4 M9.4 11.6 H13.6 A2.5 2.5 0 0 1 13.6 16.6 H9.4 M11.4 5.6 V7.4 M11.4 16.6 V18.4', 1.6)}</>,
  'grid-outline': c => <>{rr(c, 4, 4, 6.6, 6.6, 1.9)}{rr(c, 13.4, 4, 6.6, 6.6, 1.9)}{rr(c, 4, 13.4, 6.6, 6.6, 1.9)}{rr(c, 13.4, 13.4, 6.6, 6.6, 1.9)}</>,
  'add-circle': c => <><Circle cx="12" cy="12" r="9.4" fill={c} />{sw(C.bg, 'M12 7.6 V16.4 M7.6 12 H16.4', 2.1)}</>,
  'folder-open-outline': c => <>{sk(c, 'M3.6 8.2 V6.4 A1.8 1.8 0 0 1 5.4 4.6 H9.4 L11.6 7 H18.6 A1.8 1.8 0 0 1 20.4 8.8 V10')}{sk(c, 'M3.8 19.4 H18.4 A1.6 1.6 0 0 0 19.9 18.3 L21.4 11.9 A1.2 1.2 0 0 0 20.2 10.4 H6.6 A1.6 1.6 0 0 0 5.1 11.6 L3.4 18.3 A0.8 0.8 0 0 0 3.8 19.4 Z')}</>,
  'mail-outline': c => <>{rr(c, 3.2, 5.4, 17.6, 13.2, 3.2)}{sk(c, 'M4.2 7.6 L12 13.2 L19.8 7.6')}</>,
  'mic-off-outline': c => <>{rr(c, 9, 3.4, 6, 11.2, 3)}{sk(c, 'M5.6 11.4 A6.4 6.4 0 0 0 18.4 11.4 M12 17.8 V20.8 M4 4 L20 20')}</>,
  'person-circle': c => <><Circle cx="12" cy="12" r="9.4" fill={c} /><Circle cx="12" cy="9.4" r="3" fill={C.bg} /><Path d="M6.6 18 C7.4 15.4 9.4 14.2 12 14.2 C14.6 14.2 16.6 15.4 17.4 18 C16 19.4 14.1 20 12 20 C9.9 20 8 19.4 6.6 18 Z" fill={C.bg} /></>,
  'swap-vertical': c => <>{sk(c, 'M8 20 V5 M4.6 8.4 L8 5 L11.4 8.4')}{sk(c, 'M16 4 V19 M12.6 15.6 L16 19 L19.4 15.6')}</>,
  'volume-medium-outline': c => <>{sk(c, 'M4 9.6 H7.4 L12 5.6 V18.4 L7.4 14.4 H4 Z')}{sk(c, 'M15.4 9.2 A4 4 0 0 1 15.4 14.8')}</>,
  'cloud-offline': c => <>{sk(c, 'M7.2 18.4 H17 A3.8 3.8 0 0 0 17.9 10.9 A5.6 5.6 0 0 0 7.2 9.4 A4.5 4.5 0 0 0 7.2 18.4 Z')}{sk(c, 'M4 4 L20 20')}</>,
  language: c => <><Circle cx="10.6" cy="10.6" r="7.6" stroke={c} {...IS} /><Ellipse cx="10.6" cy="10.6" rx="3.3" ry="7.6" stroke={c} {...IS} />{sk(c, 'M3 10.6 H18.2 M4.4 6.6 H16.8 M4.4 14.6 H16.8')}<Rect x="12.6" y="12.6" width="10" height="10" rx="3.2" fill={C.bg} stroke={c} strokeWidth={1.6} />{sw(c, 'M15.2 20.4 L17.6 15.2 L20 20.4 M16.2 18.6 H19', 1.5)}</>,
  'paint-roller': c => <><Rect x="3.4" y="3.4" width="14.4" height="6.6" rx="2.3" fill={c} fillOpacity={0.22} stroke={c} {...IS} />{sk(c, 'M17.8 6.7 H20.4 V12.2 H12.4 V15')}<Rect x="10.4" y="15" width="4" height="6.2" rx="1.5" fill={c} />{sk(c, 'M6.4 6.7 H13')}</>,
  'image-outline': c => <>{rr(c, 3.4, 4.6, 17.2, 14.8, 4)}<Circle cx="8.6" cy="9.8" r="1.7" fill={c} />{sk(c, 'M4.6 17.4 L9.8 12.6 L13.4 15.8 L16.4 13.2 L19.6 16.6')}</>,
  'cloud-upload-outline': c => <>{sk(c, 'M7.4 18 H16.8 A3.9 3.9 0 0 0 17.6 10.3 A5.4 5.4 0 0 0 7.3 9.2 A4.4 4.4 0 0 0 7.4 18 Z')}{sk(c, 'M12 15.6 V10.6 M9.6 13 L12 10.6 L14.4 13')}</>,
  'film-outline': c => <>{rr(c, 3.4, 5, 17.2, 14, 3.4)}{sk(c, 'M8.4 5 V19 M15.6 5 V19 M3.4 9.6 H8.4 M3.4 14.4 H8.4 M15.6 9.6 H20.6 M15.6 14.4 H20.6')}</>,
  'document-text-outline': c => <>{sk(c, 'M6.4 3.6 H14 L18.6 8.2 V19.4 A1.2 1.2 0 0 1 17.4 20.6 H6.4 A1.2 1.2 0 0 1 5.2 19.4 V4.8 A1.2 1.2 0 0 1 6.4 3.6 Z')}{sk(c, 'M13.8 3.8 V8.4 H18.4 M8.4 12.6 H15.6 M8.4 16 H13.4')}</>,
  'trending-up': c => sk(c, 'M3.6 16.8 L9.4 11 L13 14.6 L20.4 7.2 M15.4 7.2 H20.4 V12.2'),
  'pencil-outline': c => sk(c, 'M4.4 19.6 L5.2 15.4 L15.8 4.8 A1.9 1.9 0 0 1 18.5 4.8 L19.2 5.5 A1.9 1.9 0 0 1 19.2 8.2 L8.6 18.8 Z M14.4 6.2 L17.8 9.6'),
  'leaf-outline': c => sk(c, 'M5 19 C4.4 11 9.6 5 19.6 4.4 C20 14.4 14 19.6 5 19 Z M5 19 L13 11'),
  'compass-outline': c => <><Circle cx="12" cy="12" r="8.8" stroke={c} {...IS} /><Path d="M15.6 8.4 L13.4 13.4 L8.4 15.6 L10.6 10.6 Z" fill={c} fillOpacity={0.25} stroke={c} strokeWidth={1.6} strokeLinejoin="round" /></>,
  'heart-circle': c => <><Circle cx="12" cy="12" r="9.4" fill={c} /><Path d="M12 16.6 C8 13.6 6.8 12.2 6.8 10.6 C6.8 9.3 7.8 8.4 9 8.4 C10.2 8.4 11.2 9 12 10 C12.8 9 13.8 8.4 15 8.4 C16.2 8.4 17.2 9.3 17.2 10.6 C17.2 12.2 16 13.6 12 16.6 Z" fill={C.bg} /></>,
});
const I = ({ name, size = 24, color = '#fff', style }) => {
  const g = ICONS[name];
  if (!g) return <IO name={name} size={size} color={color} style={style} />;
  return <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>{g(color)}</Svg>;
};

const Ctx = createContext(null);

const Logo = ({ size = 120 }) => (
  <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: size / 24 }}>
    {[1, 0.85, 0.7, 0.55, 0.4, 0.25].map((h, i) => (
      <G key={i} colors={GR} style={{ width: size / 9, height: size * h, borderRadius: size / 18 }} />
    ))}
  </View>
);
// Zunzún (colibrí) estático: cuerpo + dos alas, mismas imágenes del splash
const ZunzunLogo = ({ size = 120 }) => (
  <View style={{ width: size, height: (size * 456) / 520 }}>
    {[ZIMG.wb, ZIMG.body, ZIMG.wf].map((u, i) => (
      <Image key={i} source={{ uri: u }} style={{ position: 'absolute', left: 0, top: 0, width: size, height: (size * 456) / 520 }} />
    ))}
  </View>
);
// Ícono Premium: el zunzún cian y morado (imagen propia), sin círculo
const PremLogo = ({ size = 28, on }) => (
  <Image source={{ uri: PIMG }} resizeMode="contain" style={{ width: size * 1.2, height: (size * 1.2 * 211) / 240, opacity: on ? 1 : 0.8 }} />
);
// Íconos modernos de la barra inferior (trazo fino; activo = relleno con degradado de la marca)
const TabIcon = ({ k, on, size = 26 }) => {
  const col = on ? 'url(#tbg)' : C.g;
  const fl = on ? 'url(#tbg)' : 'none';
  const sw = 1.8;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Defs>
        <SG id="tbg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24">
          <Stop offset="0" stopColor={GR[0]} />
          <Stop offset="1" stopColor={GR[1]} />
        </SG>
      </Defs>
      {k === 'home' && <Path d="M3.8 10.4 L11.2 4.1 a1.2 1.2 0 0 1 1.6 0 l7.4 6.3 a1.2 1.2 0 0 1 .4 .9 V19.2 a1.8 1.8 0 0 1 -1.8 1.8 H15.3 v-5.4 a1.3 1.3 0 0 0 -1.3 -1.3 h-4 a1.3 1.3 0 0 0 -1.3 1.3 V21 H5.2 a1.8 1.8 0 0 1 -1.8 -1.8 V11.3 a1.2 1.2 0 0 1 .4 -.9 Z" fill={fl} stroke={col} strokeWidth={sw} strokeLinejoin="round" />}
      {k === 'search' && (
        <>
          <Circle cx="10.6" cy="10.6" r="6.3" fill="none" stroke={col} strokeWidth={on ? 2.5 : sw} />
          <Path d="M15.6 15.6 L20.2 20.2" stroke={col} strokeWidth={on ? 2.7 : sw} strokeLinecap="round" />
        </>
      )}
      {k === 'lib' && (
        <>
          <Rect x="2.8" y="4" width="3.6" height="16" rx="1.2" fill={fl} stroke={col} strokeWidth={sw} strokeLinejoin="round" />
          <Rect x="8.4" y="4" width="3.6" height="16" rx="1.2" fill={fl} stroke={col} strokeWidth={sw} strokeLinejoin="round" />
          <Path d="M14.06 5.46 L17.50 4.41 L21.94 18.94 L18.50 19.99 Z" fill={fl} stroke={col} strokeWidth={sw} strokeLinejoin="round" />
        </>
      )}
    </Svg>
  );
};
// ===== Insignia de Artista Verificado: sello negro de picos con contorno y nota dorados (solo negro y dorado) =====
const AnimatedPath = Animated.createAnimatedComponent(Path);
const VB = (() => {
  const n = 36, P = [];
  for (let k = 0; k < n * 2; k++) {
    const r = k % 2 === 0 ? 47 : 40;
    const a = Math.PI + (Math.PI * k) / n;
    P.push([50 + r * Math.cos(a), 50 + r * Math.sin(a)]);
  }
  const f = p => p[0].toFixed(2) + ' ' + p[1].toFixed(2);
  const len = (A, B) => Math.hypot(A[0] - B[0], A[1] - B[1]);
  let L = 0;
  for (let k = 0; k < P.length; k++) L += len(P[k], P[(k + 1) % P.length]);
  const d = 'M' + P.map(f).join('L') + 'Z';
  const top = 'M' + P.slice(0, n + 1).map(f).join('L');                                   // de la punta izquierda a la derecha por arriba
  const bot = 'M' + [P[0], ...P.slice(n, 2 * n).reverse()].map(f).join('L');              // de la punta izquierda a la derecha por abajo
  return { d, top, bot, L, H: L / 2 };
})();
const GOLD1 = '#DDB556', GOLD2 = '#F6E2A0', GOLD3 = '#B8902F';
const SPARK = 'M12 0C12.8 7 17 11.2 24 12C17 12.8 12.8 17 12 24C11.2 17 7 12.8 0 12C7 11.2 11.2 7 12 0Z';
const Spark = ({ s, c = GOLD2 }) => (
  <Svg width={s} height={s} viewBox="0 0 24 24"><Path d={SPARK} fill={c} /></Svg>
);
// Cara de la insignia: sello negro + contorno dorado que se dibuja + brillo viajero + nota dorada
const BadgeFace = ({ size, draw, pulse, shine, shineOp, note, glow, beat }) => {
  const seg = 15;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <SG id="zg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="100">
            <Stop offset="0" stopColor={GOLD2} />
            <Stop offset="0.5" stopColor={GOLD1} />
            <Stop offset="1" stopColor={GOLD3} />
          </SG>
        </Defs>
        <Path d={VB.d} fill="#171717" />
        <Path d={VB.d} fill="none" stroke="#2B2411" strokeWidth="1.2" strokeLinejoin="round" />
        <AnimatedPath d={VB.d} fill="none" stroke="url(#zg)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"
          strokeDasharray={VB.L + ' ' + VB.L} strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [VB.L, 0] })} />
        {pulse && (
          <AnimatedPath d={VB.d} fill="none" stroke={GOLD2} strokeLinejoin="round"
            strokeWidth={pulse.interpolate({ inputRange: [0, 1], outputRange: [2.4, 6] })}
            strokeOpacity={pulse.interpolate({ inputRange: [0, 1], outputRange: [0, 0.95] })} />
        )}
        {shine && [VB.top, VB.bot].map((p, i) => (
          <AnimatedPath key={i} d={p} fill="none" stroke="#FFF3C4" strokeWidth="3.4" strokeLinecap="round"
            strokeDasharray={seg + ' ' + (VB.H + seg)}
            strokeDashoffset={shine.interpolate({ inputRange: [0, 1], outputRange: [seg, -VB.H] })}
            strokeOpacity={shineOp} />
        ))}
      </Svg>
      {glow && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, opacity: glow }}>
          <Svg width={size} height={size} viewBox="0 0 100 100">
            <Defs>
              <RG id="zgl" cx="50" cy="50" r="36" gradientUnits="userSpaceOnUse">
                <Stop offset="0" stopColor={GOLD2} stopOpacity="0.8" />
                <Stop offset="1" stopColor={GOLD1} stopOpacity="0" />
              </RG>
            </Defs>
            <Circle cx="50" cy="50" r="36" fill="url(#zgl)" />
          </Svg>
        </Animated.View>
      )}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, opacity: note,
        transform: [{ scale: note.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }, { scale: beat || 1 }] }}>
        <Svg width={size} height={size} viewBox="0 0 100 100">
          <Defs>
            <SG id="zn" gradientUnits="userSpaceOnUse" x1="36" y1="30" x2="64" y2="70">
              <Stop offset="0" stopColor={GOLD2} />
              <Stop offset="0.55" stopColor={GOLD1} />
              <Stop offset="1" stopColor={GOLD3} />
            </SG>
          </Defs>
          <Ellipse cx="45.5" cy="62.7" rx="8.3" ry="6.4" fill="url(#zn)" transform="rotate(-28 45.5 62.7)" />
          <Rect x="51.3" y="31" width="2.2" height="33" fill="url(#zn)" />
          <Path d="M51.3 31H53C54.2 33.2 62.5 35.8 62.5 42V45.2C61.4 42.4 57.5 40.4 53.4 39V31Z" fill="url(#zn)" />
        </Svg>
      </Animated.View>
    </View>
  );
};
// Estallido de destellos dorados (confeti / sparkles) hacia todas las direcciones
const Burst = ({ t, n = 5, dist = 40, sz = 8, cx = 0, cy = 0 }) => {
  const items = useRef(null);
  if (!items.current) {
    const rnd = i => { const x = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
    items.current = Array.from({ length: n }, (_, i) => {
      const a = (Math.PI * 2 * i) / n + (rnd(i) - 0.5) * 0.5;
      const d = dist * (0.55 + 0.45 * rnd(i + 50));
      return { dx: d * Math.cos(a), dy: d * Math.sin(a), s: sz * (0.6 + 0.9 * rnd(i + 99)), dot: i % 3 === 2, c: [GOLD2, GOLD1, '#EFD27A'][i % 3] };
    });
  }
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: cx, top: cy }}>
      {items.current.map((o, i) => (
        <Animated.View key={i} style={{ position: 'absolute', left: -o.s / 2, top: -o.s / 2, width: o.s, height: o.s,
          opacity: t.interpolate({ inputRange: [0, 0.1, 0.65, 1], outputRange: [0, 1, 0.9, 0] }),
          transform: [
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, o.dx] }) },
            { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, o.dy] }) },
            { scale: t.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.2, 1.1, 0.35] }) },
          ] }}>
          {o.dot ? <View style={{ width: o.s * 0.5, height: o.s * 0.5, margin: o.s * 0.25, borderRadius: o.s, backgroundColor: o.c }} /> : <Spark s={o.s} c={o.c} />}
        </Animated.View>
      ))}
    </View>
  );
};
// ANIMACIÓN 1 (normal, siempre en el perfil)
const GoldVerified = ({ size = 26, quiet = false }) => {
  const nd = { useNativeDriver: true }, js = { useNativeDriver: false };
  const pop = useRef(new Animated.Value(quiet ? 1 : 0)).current;
  const draw = useRef(new Animated.Value(quiet ? 1 : 0)).current;
  const note = useRef(new Animated.Value(quiet ? 1 : 0)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const shine = useRef(new Animated.Value(0)).current;
  const shineOp = useRef(new Animated.Value(0)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const tip = useRef(new Animated.Value(0)).current;
  const bump = useRef(new Animated.Value(1)).current;
  const sp = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const [pos, setPos] = useState([[0, 0], [0, 0], [0, 0]]);
  useEffect(() => {
    const timers = [];
    if (!quiet) {
      // 1) POP suave + contorno dorado que se dibuja en 0.7 s
      Animated.timing(pop, { toValue: 1, duration: 480, easing: Easing.out(Easing.back(1.6)), ...nd }).start();
      Animated.timing(draw, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.cubic), ...js }).start();
      // 2) la nota aparece 0.2 s después con un pequeño brillo
      timers.push(setTimeout(() => {
        Animated.timing(note, { toValue: 1, duration: 380, easing: Easing.out(Easing.quad), ...nd }).start();
        Animated.sequence([
          Animated.timing(glow, { toValue: 0.8, duration: 220, ...nd }),
          Animated.timing(glow, { toValue: 0, duration: 520, ...nd }),
        ]).start();
      }, 200));
    }
    // 3) cada 2.5 s, 3 destellos chiquitos en posiciones distintas del borde (0.8 s)
    const sparkle = () => {
      const a0 = Math.random() * Math.PI * 2;
      setPos([0, 1, 2].map(i => { const a = a0 + (i * Math.PI * 2) / 3 + (Math.random() - 0.5) * 0.7; return [size / 2 + size * 0.47 * Math.cos(a), size / 2 + size * 0.47 * Math.sin(a)]; }));
      sp.forEach((v, i) => {
        v.setValue(0);
        Animated.sequence([
          Animated.delay(i * 70),
          Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), ...nd }),
          Animated.timing(v, { toValue: 0, duration: 400, easing: Easing.in(Easing.quad), ...nd }),
        ]).start();
      });
    };
    // 4) cada 4 s, una luz dorada recorre el contorno de izquierda a derecha
    const shineRun = () => {
      shine.setValue(0); shineOp.setValue(1);
      Animated.sequence([
        Animated.timing(shine, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), ...js }),
        Animated.timing(shineOp, { toValue: 0, duration: 1, ...js }),
      ]).start();
    };
    const t0 = quiet ? 600 : 1300, t1 = quiet ? 1600 : 2400;
    let i1 = null, i2 = null;
    timers.push(setTimeout(() => { sparkle(); i1 = setInterval(sparkle, 2500); }, t0));
    timers.push(setTimeout(() => { shineRun(); i2 = setInterval(shineRun, 4000); }, t1));
    return () => { timers.forEach(clearTimeout); i1 && clearInterval(i1); i2 && clearInterval(i2); };
  }, []);
  // 5) al tocarla: pulso fuerte del contorno, 5 destellos a la vez y cartelito
  const tap = () => {
    Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 170, ...js }),
      Animated.timing(pulse, { toValue: 0, duration: 450, ...js }),
    ]).start();
    Animated.sequence([
      Animated.timing(bump, { toValue: 1.12, duration: 130, ...nd }),
      Animated.spring(bump, { toValue: 1, friction: 4, tension: 200, ...nd }),
    ]).start();
    burst.setValue(0);
    Animated.timing(burst, { toValue: 1, duration: 800, easing: Easing.out(Easing.cubic), ...nd }).start();
    Animated.sequence([
      Animated.timing(tip, { toValue: 1, duration: 180, ...nd }),
      Animated.delay(2300),
      Animated.timing(tip, { toValue: 0, duration: 240, ...nd }),
    ]).start();
  };
  const ss = Math.max(7, size * 0.3);
  return (
    <View style={{ width: size, height: size, zIndex: 30 }}>
      <T activeOpacity={1} onPress={tap} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Animated.View style={{ width: size, height: size, opacity: pop.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] }),
          transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }, { scale: bump }] }}>
          <BadgeFace size={size} draw={draw} pulse={pulse} shine={shine} shineOp={shineOp} note={note} glow={glow} />
        </Animated.View>
      </T>
      {sp.map((v, i) => (
        <Animated.View key={i} pointerEvents="none" style={{ position: 'absolute', left: pos[i][0] - ss / 2, top: pos[i][1] - ss / 2, width: ss, height: ss,
          opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) }, { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '40deg'] }) }] }}>
          <Spark s={ss} />
        </Animated.View>
      ))}
      <Burst t={burst} n={5} dist={size * 1.0} sz={Math.max(8, size * 0.36)} cx={size / 2} cy={size / 2} />
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: size + 8, left: size / 2 - 125, width: 250, alignItems: 'center', opacity: tip,
        transform: [{ translateY: tip.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }, { scale: tip.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }}>
        <View style={{ width: 10, height: 10, backgroundColor: '#111', borderLeftWidth: 1, borderTopWidth: 1, borderColor: GOLD1, transform: [{ rotate: '45deg' }], marginBottom: -6 }} />
        <View style={{ backgroundColor: '#111', borderRadius: 12, borderWidth: 1, borderColor: GOLD1, paddingHorizontal: 14, paddingVertical: 8 }}>
          <Text style={{ color: GOLD2, fontWeight: '800', fontSize: 13, letterSpacing: 0.3 }}>Artista Verificado en Zunzunify</Text>
        </View>
      </Animated.View>
    </View>
  );
};
// ANIMACIÓN 2 (celebración, UNA sola vez al aprobarse la verificación)
const VerifiedCelebration = ({ target, onDone }) => {
  const nd = { useNativeDriver: true }, js = { useNativeDriver: false };
  const { width: W, height: H } = Dimensions.get('window');
  const BS = 150, cx = W / 2, cy = H * 0.4;
  const dim = useRef(new Animated.Value(0)).current;
  const vis = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0.2)).current;
  const draw = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const note = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const beat = useRef(new Animated.Value(1)).current;
  const txt = useRef(new Animated.Value(0)).current;
  const mv = useRef(new Animated.Value(0)).current;
  const [fly, setFly] = useState({ dx: 0, dy: 0, k: 0.17 });
  useEffect(() => {
    const timers = []; let alive = true;
    // 1) la pantalla se oscurece un poco y la insignia aparece grande con un POP fuerte
    Animated.timing(dim, { toValue: 1, duration: 350, ...nd }).start();
    Animated.timing(vis, { toValue: 1, duration: 120, ...nd }).start();
    Animated.sequence([
      Animated.timing(pop, { toValue: 1.18, duration: 240, easing: Easing.out(Easing.quad), ...nd }),
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 140, ...nd }),
    ]).start();
    // 2) el contorno se dibuja rápido y EXPLOTA en 20 destellos dorados (1.5 s)
    Animated.sequence([
      Animated.delay(250),
      Animated.timing(draw, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.cubic), ...js }),
    ]).start(({ finished }) => {
      if (!finished || !alive) return;
      Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: 120, ...js }), Animated.timing(pulse, { toValue: 0, duration: 400, ...js })]).start();
      Animated.timing(burst, { toValue: 1, duration: 1500, easing: Easing.out(Easing.cubic), ...nd }).start();
      // 3) la nota aparece con brillo fuerte y late 2 veces
      Animated.timing(note, { toValue: 1, duration: 320, easing: Easing.out(Easing.quad), ...nd }).start();
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 260, ...nd }),
        Animated.delay(1000),
        Animated.timing(glow, { toValue: 0.35, duration: 500, ...nd }),
      ]).start();
      Animated.sequence([
        Animated.delay(330),
        Animated.timing(beat, { toValue: 1.3, duration: 170, easing: Easing.out(Easing.quad), ...nd }),
        Animated.timing(beat, { toValue: 1, duration: 200, easing: Easing.inOut(Easing.quad), ...nd }),
        Animated.timing(beat, { toValue: 1.3, duration: 170, easing: Easing.out(Easing.quad), ...nd }),
        Animated.timing(beat, { toValue: 1, duration: 200, easing: Easing.inOut(Easing.quad), ...nd }),
      ]).start();
      // 4) el texto dorado sube
      Animated.sequence([Animated.delay(650), Animated.timing(txt, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), ...nd })]).start();
      // 5) 2.5 s después la insignia se encoge y viaja a su lugar junto al nombre
      timers.push(setTimeout(() => {
        if (!alive) return;
        const g = (target && target.current) || { x: W / 2 + 40, y: 150, w: 26, h: 26 };
        setFly({ dx: g.x + g.w / 2 - cx, dy: g.y + g.h / 2 - cy, k: Math.max(0.08, g.w / BS) });
        Animated.parallel([
          Animated.timing(mv, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.cubic), ...nd }),
          Animated.timing(dim, { toValue: 0, duration: 700, ...nd }),
          Animated.timing(txt, { toValue: 0, duration: 350, ...nd }),
          Animated.timing(glow, { toValue: 0, duration: 600, ...nd }),
        ]).start(() => { if (alive) onDone(); });
      }, 650 + 600 + 2500));
    });
    return () => { alive = false; timers.forEach(clearTimeout); };
  }, []);
  return (
    <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 999, elevation: 999 }}>
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: '#000', opacity: dim.interpolate({ inputRange: [0, 1], outputRange: [0, 0.65] }) }} />
      <Animated.View style={{ position: 'absolute', left: cx - BS / 2, top: cy - BS / 2, width: BS, height: BS, opacity: vis,
        transform: [
          { translateX: mv.interpolate({ inputRange: [0, 1], outputRange: [0, fly.dx] }) },
          { translateY: mv.interpolate({ inputRange: [0, 1], outputRange: [0, fly.dy] }) },
          { scale: mv.interpolate({ inputRange: [0, 1], outputRange: [1, fly.k] }) },
          { scale: pop },
        ] }}>
        <BadgeFace size={BS} draw={draw} pulse={pulse} note={note} glow={glow} beat={beat} />
        <Burst t={burst} n={20} dist={190} sz={20} cx={BS / 2} cy={BS / 2} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 24, right: 24, top: cy + BS / 2 + 34, alignItems: 'center', opacity: txt,
        transform: [{ translateY: txt.interpolate({ inputRange: [0, 1], outputRange: [32, 0] }) }] }}>
        <Text style={{ color: GOLD1, fontSize: 26, fontWeight: '900', letterSpacing: 0.5, textAlign: 'center' }}>¡Felicidades!</Text>
        <Text style={{ color: GOLD2, fontSize: 17, fontWeight: '700', textAlign: 'center', marginTop: 6 }}>Ya eres Artista Verificado en Zunzunify</Text>
      </Animated.View>
    </View>
  );
};
// Insignia verde y morada (10 mil seguidores): entra girando, la palomita se dibuja, suena un ding y late cada 2 s
const SPIKES = (() => {
  const n = 48; let d = '';
  for (let k = 0; k < n * 2; k++) {
    const r = k % 2 ? 38.5 : (k % 4 === 0 ? 50 : 47.5);
    const a = (Math.PI * k) / n - Math.PI / 2;
    d += (k ? 'L' : 'M') + (50 + r * Math.cos(a)).toFixed(2) + ' ' + (50 + r * Math.sin(a)).toFixed(2);
  }
  return d + 'Z';
})();
const GreenVerified = ({ size = 26 }) => {
  const enter = useRef(new Animated.Value(0)).current;  // giro + llegada desde la izquierda
  const pop = useRef(new Animated.Value(0.2)).current;  // POP grande
  const beat = useRef(new Animated.Value(1)).current;   // latido
  const bounce = useRef(new Animated.Value(1)).current; // rebote al tocar
  const draw = useRef(new Animated.Value(46)).current;  // palomita que se dibuja sola
  const tip = useRef(new Animated.Value(0)).current;    // cartelito
  useEffect(() => {
    const nd = { useNativeDriver: true };
    const hb = Animated.loop(Animated.sequence([
      Animated.timing(beat, { toValue: 1.13, duration: 130, easing: Easing.out(Easing.quad), ...nd }),
      Animated.timing(beat, { toValue: 1, duration: 170, easing: Easing.inOut(Easing.quad), ...nd }),
      Animated.timing(beat, { toValue: 1.07, duration: 110, easing: Easing.out(Easing.quad), ...nd }),
      Animated.timing(beat, { toValue: 1, duration: 190, easing: Easing.inOut(Easing.quad), ...nd }),
      Animated.delay(1400),
    ]));
    // 1) entra girando 360° desde la izquierda y aterriza con un POP
    Animated.parallel([
      Animated.timing(enter, { toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), ...nd }),
      Animated.sequence([
        Animated.timing(pop, { toValue: 1.55, duration: 520, easing: Easing.out(Easing.quad), ...nd }),
        Animated.spring(pop, { toValue: 1, friction: 3, tension: 200, ...nd }),
      ]),
    ]).start();
    // 2) la palomita se escribe sola en 0.5 s
    Animated.sequence([
      Animated.delay(450),
      Animated.timing(draw, { toValue: 0, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: false }),
    ]).start();
    // 3) ding corto al mismo tiempo
    let pl = null;
    const td = setTimeout(() => { try { pl = createAudioPlayer({ uri: DING }); pl.volume = 0.9; pl.play(); } catch (e) {} }, 450);
    // 4) después, latido suave cada 2 s
    const th = setTimeout(() => hb.start(), 1150);
    return () => { clearTimeout(td); clearTimeout(th); hb.stop(); try { pl && pl.remove && pl.remove(); } catch (e) {} };
  }, []);
  // 5) al tocarla: rebota y sale el cartelito
  const tap = () => {
    Animated.sequence([
      Animated.timing(bounce, { toValue: 1.4, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(bounce, { toValue: 1, friction: 3, tension: 220, useNativeDriver: true }),
    ]).start();
    Animated.sequence([
      Animated.timing(tip, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.delay(2300),
      Animated.timing(tip, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start();
  };
  return (
    <View style={{ width: size, height: size, zIndex: 30 }}>
      <T activeOpacity={1} onPress={tap} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Animated.View style={{ width: size, height: size, opacity: enter.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 1] }),
          transform: [
            { translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [-180, 0] }) },
            { rotate: enter.interpolate({ inputRange: [0, 1], outputRange: ['-360deg', '0deg'] }) },
            { scale: pop }, { scale: beat }, { scale: bounce },
          ] }}>
          <Svg width={size} height={size} viewBox="0 0 100 100">
            <Defs>
              <SG id="vbg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0">
                <Stop offset="0" stopColor="#00F25A" />
                <Stop offset="1" stopColor="#8F0FF7" />
              </SG>
            </Defs>
            <Path d={SPIKES} fill="url(#vbg)" />
            <Circle cx="50" cy="50" r="30.4" fill="#FFFFFF" />
            <Circle cx="50" cy="50" r="28.2" fill="url(#vbg)" />
            <AnimatedPath d="M35.6 49 L46.2 60.5 L64.4 40.4" stroke="#FFFFFF" strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray="44 100" strokeDashoffset={draw} />
          </Svg>
        </Animated.View>
      </T>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: size + 6, left: size / 2 - 115, width: 230, alignItems: 'center', opacity: tip,
        transform: [{ translateY: tip.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }, { scale: tip.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] }}>
        <View style={{ width: 10, height: 10, backgroundColor: '#16414F', transform: [{ rotate: '45deg' }], marginBottom: -5 }} />
        <View style={{ backgroundColor: '#16414F', borderRadius: 12, paddingHorizontal: 13, paddingVertical: 8 }}>
          <Text style={{ color: C.w, fontWeight: '800', fontSize: 13 }}>Artista verificado en Zunzunify</Text>
        </View>
      </Animated.View>
    </View>
  );
};
// Verificado = plan de artista de pago (Pro o Estrella) + 10 mil seguidores (verde y morada); desde 50 mil seguidores la insignia es negra y dorada
const isVer = u => !!u && ['a_pro', 'a_star'].includes(u.aplan) && (u.followers || 0) >= 10000;
const isGold = u => isVer(u) && (u.followers || 0) >= 50000;
const VerifiedBadge = ({ size = 26, quiet = false, gold = false }) => (gold ? <GoldVerified size={size} quiet={quiet} /> : <GreenVerified size={size} />);

const Cover = ({ c, size = 52, r = 12, ic = 'musical-notes', img }) => (img ? <Image source={{ uri: img }} style={{ width: size, height: size, borderRadius: r, backgroundColor: c }} /> : (
  <G colors={[c, c + 'AA', C.card]} locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: r, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
    <View style={{ position: 'absolute', top: -size * 0.35, left: -size * 0.2, width: size * 0.9, height: size * 0.9, borderRadius: size * 0.45, backgroundColor: 'rgba(255,255,255,0.14)' }} />
    <I name={ic} size={size / 2.4} color="#fff" />
  </G>
));
// Ícono de letras: micrófono con burbuja de diálogo (como en la imagen)
const LyricsIcon = ({ size = 26, color = C.g }) => (
  <Svg width={size} height={size} viewBox="0 0 100 100">
    <Defs>
      <SG id="lyg" x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor={color} />
        <Stop offset="1" stopColor={color} stopOpacity="0.75" />
      </SG>
    </Defs>
    {/* cuerpo del micrófono */}
    <Rect x="36" y="8" width="28" height="44" rx="14" fill="none" stroke={color} strokeWidth="6" />
    {/* líneas de nota dentro del mic */}
    <Path d="M44 26 H56 M44 36 H52" stroke={color} strokeWidth="4" strokeLinecap="round" />
    {/* arco exterior + base */}
    <Path d="M20 52 A30 30 0 0 0 80 52" fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" />
    <Path d="M50 82 V62" stroke={color} strokeWidth="6" strokeLinecap="round" />
    <Path d="M34 82 H66" stroke={color} strokeWidth="6" strokeLinecap="round" />
    {/* burbuja de diálogo pequeña arriba-derecha */}
    <Rect x="62" y="4" width="34" height="24" rx="8" fill={color} opacity="0.9" />
    <Path d="M68 34 L62 28 L78 28 Z" fill={color} opacity="0.9" />
    <Path d="M70 12 H88 M70 20 H84" stroke={color === C.g ? C.bg : '#07181F'} strokeWidth="3.5" strokeLinecap="round" />
  </Svg>
);
// ===== Íconos de dispositivos de audio (estilo Apple Music: trazo fino y siluetas simples) =====
const devKind = d => {
  if (!d) return 'airplay';
  const n = (d.name || '').toLowerCase();
  if (/airpods\s*max/.test(n)) return 'airpodsmax';
  if (/airpods\s*pro/.test(n)) return 'airpodspro';
  if (/airpod|earbud|buds|\bpods?\b/.test(n)) return 'airpods';
  if (/homepod/.test(n)) return 'homepod';
  if (/beats|headphone|headset|wh-|xm\d|quietcomfort|bose qc|jabra|studio|auricular/.test(n)) return 'headphones';
  if (/speaker|bocina|jbl|soundlink|charge|flip|anker|boom|echo|altavoz|sonos/.test(n)) return 'speaker';
  if (/carplay|\bcar\b|auto|coche|ford|toyota|kia|hyundai|bmw|audi|mercedes|chevrolet|honda|mazda|nissan|volks/.test(n)) return 'car';
  if (/\btv\b|roku|chromecast|fire stick/.test(n)) return 'tv';
  return 'bluetooth';
};
const DevIcon = ({ kind = 'bluetooth', size = 24, color = '#fff' }) => {
  const p = { fill: 'none', stroke: color, strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const bud = (cx, r, hw, yj, end) => `M${cx - hw} ${yj} A${r} ${r} 0 1 1 ${cx + hw} ${yj} V${end} a${hw} ${hw} 0 0 1 ${-2 * hw} 0 Z`;
  let g = null;
  if (kind === 'airpods') g = <><Path d={bud(6.8, 4, 1.4, 10.6, 18.6)} {...p} /><Path d={bud(17.2, 4, 1.4, 10.6, 18.6)} {...p} /></>;
  else if (kind === 'airpodspro') g = <><Path d={bud(6.9, 3.8, 1.3, 10.2, 16.4)} {...p} /><Path d={bud(17.1, 3.8, 1.3, 10.2, 16.4)} {...p} /></>;
  else if (kind === 'airpodsmax') g = <><Path d="M4.6 14 V12 A7.4 7.4 0 0 1 19.4 12 V14" {...p} /><Rect x="3.2" y="12.6" width="4.6" height="8" rx="2.3" {...p} /><Rect x="16.2" y="12.6" width="4.6" height="8" rx="2.3" {...p} /></>;
  else if (kind === 'headphones') g = <><Path d="M4.4 15 V12 A7.6 7.6 0 0 1 19.6 12 V15" {...p} /><Rect x="3.2" y="13.6" width="4" height="6.8" rx="1.8" {...p} /><Rect x="16.8" y="13.6" width="4" height="6.8" rx="1.8" {...p} /></>;
  else if (kind === 'homepod') g = <><Rect x="6" y="3.4" width="12" height="17.2" rx="6" {...p} /><Path d="M9.6 7.2 H14.4 M9.4 12.4 H14.6 M9.4 15.4 H14.6" {...p} /></>;
  else if (kind === 'speaker') g = <><Rect x="3.4" y="6.8" width="17.2" height="10.4" rx="5.2" {...p} /><Circle cx="12" cy="12" r="2.4" {...p} /><Circle cx="7.4" cy="12" r="0.6" fill={color} /><Circle cx="16.6" cy="12" r="0.6" fill={color} /></>;
  else if (kind === 'car') g = <><Path d="M6.2 11 L8.2 6.9 A1.6 1.6 0 0 1 9.6 6.1 H14.4 A1.6 1.6 0 0 1 15.8 6.9 L17.8 11" {...p} /><Path d="M3.4 17 V13 A2 2 0 0 1 5.4 11 H18.6 A2 2 0 0 1 20.6 13 V17 A1 1 0 0 1 19.6 18 H4.4 A1 1 0 0 1 3.4 17 Z" {...p} /><Circle cx="7.6" cy="18" r="1.9" fill={color} /><Circle cx="16.4" cy="18" r="1.9" fill={color} /></>;
  else if (kind === 'tv') g = <><Rect x="3" y="4.6" width="18" height="12" rx="2.2" {...p} /><Path d="M8.6 20.2 H15.4 M12 16.6 V20.2" {...p} /></>;
  else if (kind === 'phone') g = <><Rect x="6.8" y="2.6" width="10.4" height="18.8" rx="2.8" {...p} /><Path d="M10.6 5.4 H13.4" {...p} /></>;
  else if (kind === 'airplay') g = <><Path d="M7.4 17.2 A8.2 8.2 0 1 1 16.6 17.2" {...p} /><Path d="M9.5 15 A5.1 5.1 0 1 1 14.5 15" {...p} /><Path d="M12 14.6 L16.4 20.4 H7.6 Z" fill={color} stroke={color} strokeWidth="1" strokeLinejoin="round" /></>;
  else g = <Path d="M7 7.6 L17 16.4 L12 20.8 V3.2 L17 7.6 L7 16.4" {...p} />;
  return <Svg width={size} height={size} viewBox="0 0 24 24">{g}</Svg>;
};
const BtIcon = ({ device, size = 22, color = C.w }) => <DevIcon kind={devKind(device)} size={size} color={color} />;
const GoogleLogo = ({ size = 24 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <Path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <Path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
    <Path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
  </Svg>
);
const LikeBtn = ({ on, onPress, size = 30, off = C.w }) => {
  const sc = useRef(new Animated.Value(1)).current;
  const br = useRef(new Animated.Value(0)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (on) {
      sc.setValue(0.55); br.setValue(0);
      Animated.parallel([
        Animated.spring(sc, { toValue: 1, friction: 3, tension: 170, useNativeDriver: true }),
        Animated.timing(br, { toValue: 1, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start();
    } else {
      Animated.sequence([
        Animated.timing(sc, { toValue: 0.75, duration: 80, useNativeDriver: true }),
        Animated.spring(sc, { toValue: 1, friction: 5, useNativeDriver: true }),
      ]).start();
    }
  }, [on]);
  return (
    <T onPress={onPress} activeOpacity={0.8} style={{ padding: size > 26 ? 8 : 6 }}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        {on && [0, 1, 2, 3, 4, 5, 6, 7].map(i => {
          const an = (i * Math.PI) / 4;
          const d = size * 0.85;
          return (
            <Animated.View key={i} pointerEvents="none" style={{
              position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: C.p1,
              opacity: br.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 0] }),
              transform: [
                { translateX: br.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(an) * d] }) },
                { translateY: br.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(an) * d] }) },
                { scale: br.interpolate({ inputRange: [0, 1], outputRange: [1, 0.3] }) },
              ],
            }} />
          );
        })}
        <Animated.View style={{ transform: [{ scale: sc }] }}>
          <I name={on ? 'heart' : 'heart-outline'} size={size} color={on ? C.p1 : off} />
        </Animated.View>
      </View>
    </T>
  );
};
const DlBtn = ({ dl, busy, onPress, size = 30 }) => {
  const rot = useRef(new Animated.Value(0)).current;
  const sc = useRef(new Animated.Value(1)).current;
  const prev = useRef(dl);
  useEffect(() => {
    if (!busy) return undefined;
    rot.setValue(0);
    const lp = Animated.loop(Animated.timing(rot, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true }));
    lp.start();
    return () => lp.stop();
  }, [busy]);
  useEffect(() => {
    if (dl && !prev.current) { sc.setValue(0.6); Animated.spring(sc, { toValue: 1, friction: 3, tension: 170, useNativeDriver: true }).start(); }
    prev.current = dl;
  }, [dl]);
  const spin = rot.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const bx = size - 2;
  return (
    <T onPress={onPress} activeOpacity={0.8} style={{ padding: size > 26 ? 8 : 6 }}>
      <Animated.View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', transform: [{ scale: sc }] }}>
        {busy ? (
          <>
            <View style={{ position: 'absolute', width: bx, height: bx, borderRadius: bx / 2, borderWidth: 2, borderColor: 'rgba(255,255,255,0.28)' }} />
            <Animated.View style={{ position: 'absolute', width: bx, height: bx, borderRadius: bx / 2, borderWidth: 2.5, borderColor: 'transparent', borderTopColor: C.p1, transform: [{ rotate: spin }] }} />
            <I name="arrow-down" size={size * 0.5} color={C.w} />
          </>
        ) : dl ? (
          <View style={{ width: bx, height: bx, borderRadius: bx / 2, backgroundColor: C.p1, alignItems: 'center', justifyContent: 'center' }}>
            <I name="arrow-down" size={size * 0.58} color={C.bg} />
          </View>
        ) : (
          <View style={{ width: bx, height: bx, borderRadius: bx / 2, borderWidth: 2, borderColor: C.w, alignItems: 'center', justifyContent: 'center' }}>
            <I name="arrow-down" size={size * 0.5} color={C.w} />
          </View>
        )}
      </Animated.View>
    </T>
  );
};
// Insignia ULTRA: cristal ahumado con filete dorado fino, emblema facetado plano y un destello que recorre solo las letras (sin bisel, sin halo exterior, sin chispas flotantes)
const UltraBadge = ({ big }) => {
  const sw = useRef(new Animated.Value(0)).current; // destello sobre las letras
  const br = useRef(new Animated.Value(0)).current; // respiración del filete
  const [tw, setTw] = useState(0);
  useEffect(() => {
    const nd = { useNativeDriver: true };
    const a = Animated.loop(Animated.sequence([
      Animated.delay(1600),
      Animated.timing(sw, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.quad), ...nd }),
      Animated.delay(3400),
      Animated.timing(sw, { toValue: 0, duration: 0, ...nd }),
    ]));
    const b = Animated.loop(Animated.sequence([
      Animated.timing(br, { toValue: 1, duration: 2800, easing: Easing.inOut(Easing.sin), ...nd }),
      Animated.timing(br, { toValue: 0, duration: 2800, easing: Easing.inOut(Easing.sin), ...nd }),
    ]));
    a.start(); b.start();
    return () => { a.stop(); b.stop(); };
  }, []);
  const h = big ? 38 : 24;
  const fs = big ? 13 : 9.5;
  const ls = big ? 6.5 : 4.2;
  const d = big ? 18 : 12;
  const px = big ? 16 : 10;
  const band = Math.max(10, tw * 0.3);
  const x = sw.interpolate({ inputRange: [0, 1], outputRange: [-band, tw] });
  const nx = sw.interpolate({ inputRange: [0, 1], outputRange: [band, -tw] });
  const tx = { fontSize: fs, fontWeight: '800', letterSpacing: ls };
  const id = big ? 'ulb' : 'uls';
  return (
    <View style={{ alignSelf: 'center' }}>
      <GView style={{ height: h, borderRadius: h / 2, paddingHorizontal: px, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(20,15,6,0.72)', borderWidth: 1, borderColor: 'rgba(214,170,70,0.5)', overflow: 'hidden' }}>
        {/* velo de luz suave en la mitad de arriba y filo de luz fino (nada de brillo de plástico) */}
        <G colors={['rgba(255,226,150,0.10)', 'rgba(255,226,150,0)']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: h * 0.5 }} />
        <G colors={['rgba(255,240,190,0)', 'rgba(255,240,190,0.55)', 'rgba(255,240,190,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: 'absolute', top: 0, left: h * 0.4, right: h * 0.4, height: 1 }} />
        {/* el filete respira: una capa más clara que sube y baja de opacidad */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -1, left: -1, right: -1, bottom: -1, borderRadius: h / 2, borderWidth: 1, borderColor: 'rgba(255,232,160,0.9)', opacity: br.interpolate({ inputRange: [0, 1], outputRange: [0, 0.75] }) }} />
        <Svg width={d} height={d} viewBox="0 0 24 24">
          <Defs>
            <SG id={id} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#FFF0BF" />
              <Stop offset="0.55" stopColor="#E2BE62" />
              <Stop offset="1" stopColor="#B88A2C" />
            </SG>
          </Defs>
          <Path d="M7 3H17L21 9L12 21L3 9Z" fill={`url(#${id})`} />
          <Path d="M3 9H21M9.5 3L8 9L12 21M14.5 3L16 9L12 21" stroke="#7A5614" strokeOpacity="0.55" strokeWidth="0.7" strokeLinejoin="round" fill="none" />
        </Svg>
        <View style={{ width: 1, height: h * 0.42, marginHorizontal: big ? 11 : 7, backgroundColor: 'rgba(214,170,70,0.35)' }} />
        <View onLayout={e => setTw(e.nativeEvent.layout.width)} style={{ marginRight: -ls }}>
          <RNText numberOfLines={1} style={[tx, { color: '#E2BE62' }]}>ULTRA</RNText>
          {tw > 0 && (
            <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: band, overflow: 'hidden', transform: [{ translateX: x }] }}>
              <Animated.View style={{ position: 'absolute', left: 0, top: 0, transform: [{ translateX: nx }] }}>
                <RNText numberOfLines={1} style={[tx, { color: '#FFF4D2' }]}>ULTRA</RNText>
              </Animated.View>
            </Animated.View>
          )}
        </View>
      </GView>
    </View>
  );
};

// Canvas del artista: video sin sonido en bucle (necesita expo-video)
const CanvasVideo = ({ uri, size }) => {
  const p = VideoMod.useVideoPlayer(uri, v => { v.loop = true; v.muted = true; v.audioMixingMode = 'mixWithOthers'; v.play(); });
  return <VideoMod.VideoView player={p} nativeControls={false} contentFit="cover" style={{ width: size, height: size, borderRadius: 8 }} />;
};
// Canvas automático: portada con zoom lento y tinte morado y cian (cuando la canción no trae video)
const CanvasAuto = ({ img, c, size }) => {
  const z = useRef(new Animated.Value(0)).current;
  const pn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const nd = { useNativeDriver: true };
    const a = Animated.loop(Animated.sequence([Animated.timing(z, { toValue: 1, duration: 9000, easing: Easing.inOut(Easing.sin), ...nd }), Animated.timing(z, { toValue: 0, duration: 9000, easing: Easing.inOut(Easing.sin), ...nd })]));
    const b = Animated.loop(Animated.sequence([Animated.timing(pn, { toValue: 1, duration: 13000, easing: Easing.inOut(Easing.sin), ...nd }), Animated.timing(pn, { toValue: 0, duration: 13000, easing: Easing.inOut(Easing.sin), ...nd })]));
    a.start(); b.start();
    return () => { a.stop(); b.stop(); };
  }, []);
  const PU = '#9B5CFF'; const CY = '#00E5FF';
  const ab = StyleSheet.absoluteFillObject;
  return (
    <View style={{ width: size, height: size, borderRadius: 24, overflow: 'hidden', backgroundColor: '#0A0818' }}>
      <Animated.View style={{ position: 'absolute', left: -size * 0.14, top: -size * 0.14, width: size * 1.28, height: size * 1.28,
        transform: [{ scale: z.interpolate({ inputRange: [0, 1], outputRange: [1, 1.24] }) }, { translateX: pn.interpolate({ inputRange: [0, 1], outputRange: [-size * 0.05, size * 0.05] }) }, { translateY: pn.interpolate({ inputRange: [0, 1], outputRange: [size * 0.04, -size * 0.04] }) }] }}>
        {img ? <Image source={{ uri: img }} style={{ width: '100%', height: '100%' }} /> : <G colors={[c, PU, '#0A0818']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1 }} />}
      </Animated.View>
      <G colors={[PU + 'AA', 'rgba(0,0,0,0)', CY + '77']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={ab} />
      <Animated.View pointerEvents="none" style={{ position: 'absolute', right: -size * 0.2, bottom: -size * 0.2, opacity: z.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.8] }), transform: [{ scale: z.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.15] }) }] }}>
        <SpGlow size={size * 0.9} color={CY} op={0.55} id="caG" />
      </Animated.View>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: -size * 0.2, top: -size * 0.2, opacity: z.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0.35] }) }}>
        <SpGlow size={size * 0.9} color={PU} op={0.55} id="caP" />
      </Animated.View>
      <G colors={['rgba(8,6,20,0)', 'rgba(8,6,20,0.62)']} style={ab} />
    </View>
  );
};
// Canvas: visual en bucle que reemplaza la portada (Ultra y Familiar)
const CanvasView = ({ c, size }) => {
  const rings = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const loops = [];
    const timers = rings.map((r, i) => setTimeout(() => {
      const l = Animated.loop(Animated.timing(r, { toValue: 1, duration: 3600, easing: Easing.out(Easing.quad), useNativeDriver: true }));
      loops.push(l); l.start();
    }, i * 1200));
    return () => { timers.forEach(clearTimeout); loops.forEach(l => l.stop()); };
  }, []);
  return (
    <G colors={[c, '#050A0D']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={{ width: size, height: size, borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {rings.map((r, i) => (
        <Animated.View key={i} pointerEvents="none" style={{
          position: 'absolute', width: size * 0.45, height: size * 0.45, borderRadius: size * 0.225, borderWidth: 2, borderColor: '#fff',
          opacity: r.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
          transform: [{ scale: r.interpolate({ inputRange: [0, 1], outputRange: [0.5, 2.1] }) }],
        }} />
      ))}
      <I name="musical-notes" size={size * 0.22} color="#fff" />
      <View style={{ position: 'absolute', left: 12, top: 12, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
        <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 1.5 }}>CANVAS</Text>
      </View>
    </G>
  );
};
const Avatar = ({ size = 38 }) => {
  const A = useContext(Ctx);
  const me = A.me;
  return me.photo
    ? <Image source={{ uri: me.photo }} style={{ width: size, height: size, borderRadius: size / 2 }} />
    : <G colors={GR} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: C.bg, fontWeight: '800', fontSize: size * 0.42 }}>{(me.name || 'T')[0].toUpperCase()}</Text>
      </G>;
};
// Botón de ícono en cristal (cabeceras y acciones)
const IBtn = ({ name, onPress, size = 22, color = C.w, badge, style }) => (
  <T onPress={onPress} activeOpacity={0.7} style={[{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', marginLeft: 8 }, style]}>
    <I name={name} size={size} color={color} />
    {badge}
  </T>
);
const Btn = ({ children, onPress, style, ghost, off }) => (
  <T onPress={onPress} activeOpacity={0.8} style={[style, off && { opacity: 0.4 }]}>
    {ghost ? <View style={[st.btn, { backgroundColor: C.card }]}>{children}</View>
      : <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[st.btn, st.glow]}>{children}</G>}
  </T>
);
const BT = ({ t, ghost }) => <Text style={[st.btnTxt, ghost && { color: C.w }]}>{t}</Text>;
const H = ({ t }) => <Text style={st.h}>{t}</Text>;
const Head = ({ t, onBack }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: TOP, paddingHorizontal: 16, paddingBottom: 8 }}>
    <IBtn name="arrow-back" onPress={onBack} style={{ marginLeft: 0 }} />
    <Text numberOfLines={1} style={{ color: C.w, fontSize: 22, fontWeight: '800', letterSpacing: -0.3, marginLeft: 12, flex: 1 }}>{t}</Text>
  </View>
);
const Tabs = ({ v, set, items }) => (
  <View style={{ flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 18, padding: 4, marginBottom: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
    {items.map(([k, l]) => (
      <T key={k} onPress={() => set(k)} activeOpacity={0.85} style={{ flex: 1 }}>
        {v === k
          ? <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingVertical: 10, borderRadius: 14, alignItems: 'center' }}><Text style={{ color: C.bg, fontWeight: '800', fontSize: 12 }}>{l}</Text></G>
          : <View style={{ paddingVertical: 10, alignItems: 'center' }}><Text style={{ color: C.g, fontWeight: '700', fontSize: 12 }}>{l}</Text></View>}
      </T>
    ))}
  </View>
);
const Off = () => {
  const A = useContext(Ctx);
  return A.offline ? (
    <GView style={[st.card, { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20 }]}>
      <I name="cloud-offline" size={20} color={C.p1} />
      <Text style={{ color: C.w, marginLeft: 10, flex: 1 }}>Modo offline: solo tus canciones descargadas</Text>
    </GView>
  ) : null;
};


// ================= ESTILO SPOTIFY: AYUDAS =================
let SW = Math.min(Dimensions.get('window').width, MAXW); // ancho útil; se recalcula si la pantalla cambia
const greet = () => { const h = new Date().getHours(); return h >= 5 && h < 12 ? 'Buenos días' : h >= 12 && h < 19 ? 'Buenas tardes' : 'Buenas noches'; };
// Icono del saludo según la hora: sol (día), sol a medias (tarde), luna (noche)
const GreetIcon = ({ size = 20 }) => {
  const h = new Date().getHours();
  const [nm, col] = h >= 5 && h < 12 ? ['sunny', '#FFD43B'] : h >= 12 && h < 19 ? ['partly-sunny', '#FF9F43'] : ['moon', '#CFD8FF'];
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const l = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    l.start(); return () => l.stop();
  }, []);
  return <Animated.View style={{ marginLeft: 7, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }] }}><I name={nm} size={size} color={col} /></Animated.View>;
};
const durTxt = s => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const GCOL = { Salsa: '#E63946', Son: '#C9A227', Timba: '#FF8A3D', Reparto: '#FF006E', 'Reguetón cubano': '#2EC4B6', Trova: '#4CC9F0', Bolero: '#9D4EDD', Rumba: '#F4A261', 'Jazz cubano': '#3A86FF' };
const MIX = [
  { id: 'm1', n: 'Mix Salsa y Timba', c: '#E63946', f: s => ['Salsa', 'Timba', 'Songo'].includes(s.g) },
  { id: 'm2', n: 'Mix Trova y Bolero', c: '#4CC9F0', f: s => ['Bolero', 'Trova'].includes(s.g) },
  { id: 'm3', n: 'Mix Cuba Urbana', c: '#2EC4B6', f: s => /Regue|Hip|Fusi|Reparto/.test(s.g) },
  { id: 'm4', n: 'Mix Son y Jazz', c: '#C9A227', f: s => ['Son', 'Jazz cubano'].includes(s.g) },
];
const subOf = l => { const a = [...new Set(l.map(s => s.a))]; return a.slice(0, 3).join(', ') + (a.length > 3 ? ' y más' : ''); };

// ===================== PLAYLISTS OFICIALES, MIXES POR GÉNERO Y RECOMENDACIONES =====================
const ALL_GEN = [...GEN, 'Songo', 'Hip hop cubano', 'Fusión', 'Pop', 'Rock', 'Metal', 'Punk', 'Indie', 'Electrónica', 'House', 'Techno', 'Trance', 'Dubstep', 'Drum & Bass', 'Lo-fi', 'Phonk', 'Hip Hop', 'Trap', 'Drill', 'R&B', 'Soul', 'Funk', 'Jazz', 'Blues', 'Clásica', 'Instrumental', 'Reguetón', 'Dembow', 'Bachata', 'Merengue', 'Cumbia', 'Regional mexicano', 'Flamenco', 'Balada', 'Country', 'Folk', 'Reggae', 'Dancehall', 'Afrobeats', 'K-Pop', 'Gospel', 'Bandas sonoras'];
const HUES = ['#E63946', '#7B5CFF', '#2EC4B6', '#FF006E', '#3A86FF', '#FF8A3D', '#8338EC', '#06D6A0', '#EF476F', '#C9A227'];
const gcol = g => GCOL[g] || HUES[Math.max(0, ALL_GEN.indexOf(g)) % HUES.length];
const gkey = g => String(g || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9&]/g, '');
// Iguala lo que escriba el artista ("lofi", "electronica", "PHONK") con el nombre oficial del género
const canonG = g => ALL_GEN.find(x => gkey(x) === gkey(g)) || String(g || '').trim();
// Adivina el género de una canción importada a partir del nombre del archivo
const guessG = name => {
  const n = ' ' + String(name).toLowerCase().replace(/[_\-.()\[\]]+/g, ' ') + ' ';
  const hit = [['Phonk', / phonk /], ['Lo-fi', / lo ?fi /], ['Drum & Bass', / (dnb|drum (and|n) bass) /], ['Dubstep', / dubstep /], ['Techno', / techno /], ['Trance', / trance /], ['House', / (deep|tech) house /], ['Electrónica', / (edm|electronica|electrónica) /], ['Metal', / metal /], ['Rock', / rock /], ['Trap', / trap /], ['Drill', / drill /], ['Dembow', / dembow /], ['Bachata', / bachata /], ['Reparto', / reparto /], ['Salsa', / salsa /], ['Timba', / timba /], ['Bolero', / bolero /]].find(x => x[1].test(n));
  return hit ? hit[0] : 'Local';
};

// Datos de cada canción: los de la comunidad (si el servidor ya los tiene) o los de este teléfono
const metric = (A, s) => {
  const w = A.charts && A.charts[s.id];
  if (A.charts && !s.mine && !s.cloud) return w ? { p: w.p, l: w.l, rs: w.rs, rn: w.rn } : { p: 0, l: 0, rs: 0, rn: 0 };
  const r = A.rt[s.id] || 0;
  return { p: A.pc[s.id] || 0, l: A.likes.includes(s.id) ? 1 : 0, rs: r, rn: r ? 1 : 0 };
};
// Promedio ajustado: una sola nota de 5 estrellas no gana a muchas notas altas
const stars = m => (m.rn ? (m.rs + 6) / (m.rn + 2) : 0);
const CHART = {
  heard: { n: 'Lo más escuchado', short: 'Más escuchado', ic: 'headset', c: ['#FF006E', '#7B5CFF'], v: m => m.p },
  liked: { n: 'Lo más gustado', short: 'Más gustado', ic: 'heart', c: ['#EF476F', '#FF8A3D'], v: m => m.l },
  rated: { n: 'Lo más valorado', short: 'Más valorado', ic: 'star', c: ['#C9A227', '#8A5A00'], v: m => (m.rn ? stars(m) : 0) },
};
const rank = (A, list, kind, max = 50) => list.map(s => { const m = metric(A, s); return { s, v: CHART[kind].v(m), p: m.p }; })
  .filter(x => x.v > 0).sort((a, b) => b.v - a.v || b.p - a.p).slice(0, max).map(x => x.s);
// Mix: combina escuchas, me gusta y valoración; incluye todo el género y pone primero lo mejor
const mixRank = (A, list, max = 50) => {
  const ms = list.map(s => ({ s, m: metric(A, s) }));
  const mp = Math.max(1, ...ms.map(x => x.m.p)); const ml = Math.max(1, ...ms.map(x => x.m.l));
  const sc = x => 0.4 * (x.m.p / mp) + 0.35 * (x.m.l / ml) + 0.25 * (stars(x.m) / 5);
  return ms.sort((a, b) => sc(b) - sc(a)).slice(0, max).map(x => x.s);
};
const genresOf = list => [...new Set(list.map(s => s.g))].filter(g => g && g !== 'Local')
  .sort((a, b) => list.filter(s => s.g === b).length - list.filter(s => s.g === a).length);

// Recomendaciones según lo que cada persona escucha, le gusta, valora y sigue
const recommend = (A, max = 20) => {
  const gw = {}; const aw = {};
  A.songs.forEach(x => {
    const r = A.rt[x.id] || 0;
    const w = Math.min(A.pc[x.id] || 0, 10) + (A.likes.includes(x.id) ? 4 : 0) + (r ? (r - 3) * 2 : 0);
    if (w) { gw[x.g] = (gw[x.g] || 0) + w; aw[x.a] = (aw[x.a] || 0) + w; }
  });
  const gm = Math.max(1, ...Object.values(gw)); const am = Math.max(1, ...Object.values(aw));
  const day = Math.floor(Date.now() / 864e5);
  return A.avail.filter(s => !(A.rt[s.id] && A.rt[s.id] <= 2)).map(s => {
    const g = Math.max(0, gw[s.g] || 0) / gm; const a = Math.max(0, aw[s.a] || 0) / am;
    const fol = A.following.includes(s.a); const m = metric(A, s);
    const sc = 3 * g + 2 * a + (fol ? 1.5 : 0) + stars(m) / 5 - (A.pc[s.id] ? 1.5 : 0) - (A.likes.includes(s.id) ? 2 : 0) + (((s.id * 11 + day) % 17) / 17);
    const why = fol ? `Porque sigues a ${s.a}` : a >= 0.5 ? `Porque escuchas a ${s.a}` : g >= 0.3 ? `Porque te gusta ${s.g}` : 'Para descubrir';
    return { s, sc, why };
  }).sort((x, y) => y.sc - x.sc).slice(0, max);
};

const officialList = (A, k, v) => {
  const l = A.avail; const where = A.charts ? 'En toda la comunidad' : 'Según tu actividad en este teléfono';
  if (k === 'of') { const x = CHART[v]; return { t: x.n, sub: `Playlist oficial · ${where}`, c: x.c[0], ic: x.ic, songs: rank(A, l, v) }; }
  if (k === 'gm') return { t: `Mix ${v}`, sub: `Mix oficial · Lo mejor de ${v}`, c: gcol(v), ic: 'sparkles', songs: mixRank(A, l.filter(s => s.g === v)) };
  if (k === 'gh' || k === 'gl' || k === 'gr') {
    const kind = k === 'gh' ? 'heard' : k === 'gl' ? 'liked' : 'rated';
    return { t: `${v}: ${CHART[kind].short.toLowerCase()}`, sub: `Playlist oficial · ${where}`, c: gcol(v), ic: CHART[kind].ic, songs: rank(A, l.filter(s => s.g === v), kind) };
  }
  if (k === 'foryou') return { t: 'Recomendado para ti', sub: 'Se actualiza según tus gustos', c: '#7B5CFF', ic: 'sparkles', songs: recommend(A, 25).map(x => x.s) };
  return null;
};

// Devuelve título, color y canciones de cada lista (se recalcula en vivo)
const listOf = (A, key) => {
  const i = key.indexOf(':'); const k = i < 0 ? key : key.slice(0, i); const v = i < 0 ? '' : key.slice(i + 1);
  const by = ids => ids.map(id => A.songs.find(s => s.id === id)).filter(Boolean);
  const l = A.avail; const wk = Math.floor(Date.now() / 6048e5);
  let t = '', sub = '', c = C.p2, songs = [], ic;
  const off = officialList(A, k, v);
  if (off) return off;
  if (k === 'likes') { t = 'Canciones que te gustan'; sub = 'Tu música favorita'; c = '#7B5CFF'; songs = by(A.likes); }
  else if (k === 'rec') { t = 'Escuchado recientemente'; sub = 'Lo último que oíste'; c = C.p1; songs = by(A.recents); }
  else if (k === 'dl') { t = 'Descargadas'; sub = 'Disponibles sin internet'; c = '#06D6A0'; songs = by(A.dl); }
  else if (k === 'top') { t = 'Top Cuba'; sub = 'Lo más escuchado en la isla'; c = '#FF6B9D'; songs = l.slice(0, 10); }
  else if (k === 'weekly') {
    t = 'Descubrimiento semanal'; sub = 'Según lo que escuchas, nuevo cada semana'; c = '#8338EC';
    const gw = {}; const aw = {};
    A.songs.forEach(x => { const w = (A.pc[x.id] || 0) + (A.likes.includes(x.id) ? 3 : 0); if (w) { gw[x.g] = (gw[x.g] || 0) + w; aw[x.a] = (aw[x.a] || 0) + w; } });
    const gm = Math.max(1, ...Object.values(gw)); const am = Math.max(1, ...Object.values(aw));
    const sc = x => 3 * ((gw[x.g] || 0) / gm) + 1.5 * ((aw[x.a] || 0) / am) + (A.following.includes(x.a) ? 1.5 : 0) - (A.pc[x.id] ? 1.2 : 0) - (A.likes.includes(x.id) ? 1.5 : 0) + (((x.id * 7 + wk) % 13) / 13) * 1.2;
    songs = [...l].sort((a, b) => sc(b) - sc(a)).slice(0, 20);
  }
  else if (k === 'alb') { const [ar, nm] = v.split('||'); t = nm; sub = `Álbum · ${ar}`; const f = A.songs.find(x => x.a === ar && albumOf(x) === nm); c = f ? f.c : C.p2; songs = l.filter(x => x.a === ar && albumOf(x) === nm); }
  else if (k === 'mix') { const m = MIX.find(x => x.id === v); t = m.n; sub = 'Mix hecho para ti'; c = m.c; songs = l.filter(m.f); }
  else if (k === 'pl') { const p = PL.find(x => x.n === v); t = p.n; sub = 'Playlist de ZUNZUNIFY'; c = p.c[0]; songs = l.filter(p.f); }
  else if (k === 'upl') { const p = A.playlists.find(x => String(x.id) === v); t = p ? p.n : 'Playlist'; sub = p && p.collab ? 'Playlist colaborativa' : 'Tu playlist'; c = C.p2; songs = p ? by(p.ids) : []; }
  else if (k === 'mood') { const m = MOODS.find(x => x.id === v); t = m.n; sub = 'Para tu momento'; c = m.c; songs = l.filter(s => m.g.includes(s.g)); }
  else if (k === 'repeat') { t = 'En repetición'; sub = 'Lo que más reproduces'; c = '#FF6B9D'; songs = A.songs.filter(s => (A.pc[s.id] || 0) > 0).sort((a, b) => (A.pc[b.id] || 0) - (A.pc[a.id] || 0)).slice(0, 20); }
  else if (k === 'radio') { const b = A.songs.find(s => s.a === v); t = `Radio de ${v}`; sub = 'Artistas y canciones parecidos'; c = b ? b.c : C.p2; songs = l.filter(s => s.a === v || s.g === b?.g); }
  return { t, sub, c, ic, songs: songs.filter(s => l.includes(s)) };
};

const MOODS = [
  { id: 'fiesta', n: 'Fiesta', c: '#FF006E', g: ['Salsa', 'Timba', 'Reparto', 'Songo', 'Reguetón cubano'] },
  { id: 'romantica', n: 'Romántica', c: '#EF476F', g: ['Bolero', 'Trova'] },
  { id: 'relax', n: 'Relax', c: '#3A86FF', g: ['Jazz cubano', 'Son', 'Bolero'] },
  { id: 'nostalgia', n: 'Nostalgia', c: '#C9A227', g: ['Son', 'Bolero', 'Trova'] },
  { id: 'urbano', n: 'Urbano', c: '#2EC4B6', g: ['Reguetón cubano', 'Hip hop cubano', 'Reparto', 'Fusión'] },
  { id: 'ejercicio', n: 'Ejercicio', c: '#FF8A3D', g: ['Reparto', 'Reguetón cubano', 'Hip hop cubano', 'Timba'] },
  { id: 'familia', n: 'Domingo en familia', c: '#06D6A0', g: ['Son', 'Salsa', 'Bolero', 'Songo'] },
  { id: 'foco', n: 'Para concentrarte', c: '#8338EC', g: ['Jazz cubano', 'Trova'] },
];
// Novedades: solo avisos reales (pagos, vencimiento del plan, descubrimiento semanal)
const newsOf = A => {
  const n = [];
  A.pays.filter(p => p.uid === A.me.id).forEach(p => n.push({
    id: 'p' + p.id + p.st,
    ic: p.st === 'aprobado' ? 'checkmark-circle' : p.st === 'rechazado' ? 'close-circle' : 'hourglass',
    t: p.st === 'aprobado' ? `Tu plan ${PM[p.plan].n} está activo` : p.st === 'rechazado' ? `Pago rechazado (${PM[p.plan].n})` : `Pago pendiente (${PM[p.plan].n})`,
    sub: p.st === 'pendiente' ? (p.cloud ? (p.method === 'tm' ? 'Esperando la confirmación del pago' : 'Esperando tu pago') : 'Esperando la aprobación del administrador') : p.date,
  }));
  if (A.me.exp) {
    const d = Math.ceil((A.me.exp - Date.now()) / 864e5);
    if (d <= 5) n.push({ id: 'exp' + d, ic: 'time', t: d > 0 ? `Tu plan vence en ${d} día(s)` : 'Tu plan venció', sub: 'Renueva desde Planes', go: 'plans' });
  }
  (A.avisos || []).forEach(x => n.push({ id: 'rq' + x.id, ic: 'musical-notes', t: `Ya está disponible: ${x.title}`, sub: x.artist || (x.kind === 'album' ? 'Álbum' : 'Canción') }));
  n.push({ id: 'wk' + Math.floor(Date.now() / 6048e5), ic: 'sparkles', t: 'Tu Descubrimiento semanal se actualizó', sub: 'Escúchalo ahora', go: 'weekly' });
  return n;
};
// Estadísticas reales de lo que has reproducido en esta app
const stats = A => {
  const rows = A.songs.map(s => ({ s, n: A.pc[s.id] || 0 })).filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  const byA = {}; const byG = {}; let sec = 0;
  rows.forEach(({ s, n }) => { byA[s.a] = (byA[s.a] || 0) + n; byG[s.g] = (byG[s.g] || 0) + n; sec += n * s.d; });
  const so = o => Object.entries(o).sort((a, b) => b[1] - a[1]);
  return { songs: rows, arts: so(byA), gens: so(byG), min: Math.round(sec / 60) };
};
const VolBar = ({ v, set }) => {
  const [w, setW] = useState(1);
  const h = e => set(Math.max(0, Math.min(1, e.nativeEvent.locationX / w)));
  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
      onResponderGrant={h} onResponderMove={h} style={{ height: 30, justifyContent: 'center', flex: 1 }}>
      <View pointerEvents="none">
        <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)' }}>
          <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 4, borderRadius: 2, width: `${v * 100}%` }} />
        </View>
        <View style={{ position: 'absolute', left: `${v * 100}%`, marginLeft: -7, top: -5, width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff' }} />
      </View>
    </View>
  );
};
const SH = ({ t }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 26, marginBottom: 8 }}>
    <G colors={GR} style={{ width: 4, height: 18, borderRadius: 2, marginRight: 10 }} />
    <Text style={{ color: C.w, fontSize: 18, fontWeight: '800', letterSpacing: -0.2 }}>{t}</Text>
  </View>
);
const SRow = ({ ic, t, sub, onPress, right, col }) => (
  <T onPress={onPress} activeOpacity={onPress ? 0.75 : 1} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' }}>
    {!!ic && (
      <View style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginRight: 12, backgroundColor: col ? 'rgba(255,90,90,0.14)' : `rgba(${C.rgb},0.13)` }}>
        <I name={ic} size={21} color={col || C.p1} />
      </View>
    )}
    <View style={{ flex: 1 }}>
      <Text style={{ color: col || C.w, fontSize: 15.5, fontWeight: '700' }}>{t}</Text>
      {!!sub && <Text style={{ color: C.g, fontSize: 12, marginTop: 2 }}>{sub}</Text>}
    </View>
    {right !== undefined ? right : (onPress ? <I name="chevron-forward" size={20} color={C.g} /> : null)}
  </T>
);
const SSw = ({ v, set }) => <Switch value={v} onValueChange={set} trackColor={{ false: 'rgba(255,255,255,0.16)', true: C.p2 }} thumbColor={v ? C.p1 : '#E8EEF0'} />;

const BackBtn = ({ onPress }) => (
  <T onPress={onPress} style={{ position: 'absolute', top: TOP, left: 12, width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
    <I name="arrow-back" size={22} color={C.w} />
  </T>
);
const Sh = ({ t, onMore }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, marginTop: 28, marginBottom: 14 }}>
    <G colors={GR} style={{ width: 4, height: 22, borderRadius: 2, marginRight: 10 }} />
    <Text style={{ color: C.w, fontSize: 22, fontWeight: '800', letterSpacing: -0.3, flex: 1 }}>{t}</Text>
    {onMore && (
      <T onPress={onMore} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, paddingLeft: 12, paddingRight: 6, paddingVertical: 5 }}>
        <Text style={{ color: C.w, fontWeight: '700', fontSize: 12 }}>Ver todo</Text>
        <I name="chevron-forward" size={16} color={C.w} />
      </T>
    )}
  </View>
);
const Chip = ({ on, t, onPress }) => (
  <T onPress={onPress} activeOpacity={0.85}>
    {on
      ? <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 20, paddingHorizontal: 18, paddingVertical: 9 }}><Text style={{ color: C.bg, fontWeight: '800' }}>{t}</Text></G>
      : <View style={{ borderRadius: 20, paddingHorizontal: 18, paddingVertical: 9, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}><Text style={{ color: C.w, fontWeight: '700' }}>{t}</Text></View>}
  </T>
);
const Card = ({ c, t, sub, label, size = 140, onPress, img }) => (
  <T onPress={onPress} style={{ width: size }} activeOpacity={0.85}>
    <View style={{ shadowColor: c, shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 8 }}>
      <G colors={[c, c + '99', C.card]} locations={[0, 0.5, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: 18, justifyContent: 'flex-end', padding: 12, overflow: 'hidden' }}>
        {!!img && <Image source={{ uri: img }} style={{ position: 'absolute', top: 0, left: 0, width: size, height: size }} />}
        {!!img && <Image source={{ uri: img }} style={StyleSheet.absoluteFillObject} />}
        <View style={{ position: 'absolute', top: -size * 0.3, right: -size * 0.25, width: size * 0.85, height: size * 0.85, borderRadius: size * 0.43, backgroundColor: 'rgba(255,255,255,0.12)' }} />
        <View style={{ position: 'absolute', top: 10, right: 10, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.30)', alignItems: 'center', justifyContent: 'center' }}>
          <I name="play" size={14} color="#fff" style={{ marginLeft: 2 }} />
        </View>
        {label
          ? <Text style={{ color: '#fff', fontWeight: '900', fontSize: 17, letterSpacing: -0.3 }}>{label}</Text>
          : <View style={{ position: 'absolute', top: size / 2 - 22, left: 14 }}><I name="musical-notes" size={34} color="#ffffffd9" /></View>}
      </G>
    </View>
    {!!t && <Text numberOfLines={1} style={{ color: C.w, fontWeight: '800', marginTop: 10 }}>{t}</Text>}
    {!!sub && <Text numberOfLines={2} style={{ color: C.g, fontSize: 12, marginTop: t ? 1 : 8 }}>{sub}</Text>}
  </T>
);
// Barra de acciones: shuffle + botón grande de play (como Spotify)
const PlayBar = ({ label, songs, extra }) => {
  const A = useContext(Ctx);
  const here = A.src === label;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, marginVertical: 8 }}>
      {extra}
      <View style={{ flex: 1 }} />
      <T onPress={() => songs.length && A.playShuffle(songs, label)} style={{ padding: 10 }}>
        <I name="shuffle" size={28} color={A.shuffle && here ? C.p1 : C.g} />
      </T>
      <T onPress={() => { if (!songs.length) return; if (here && A.cur) A.toggle(); else A.play(songs, songs[0].id, label); }}>
        <G colors={GR} style={[st.big2, st.glow]}><I name={here && A.playing ? 'pause' : 'play'} size={30} color={C.bg} /></G>
      </T>
    </View>
  );
};

const Tag = ({ t, col = C.p1 }) => <View style={{ borderWidth: 0.8, borderColor: col, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 0.5, marginRight: 6 }}><Text style={{ color: col, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.6 }}>{t}</Text></View>;
const TierHeader = ({ ic, t, sub, col = C.p1 }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 22, marginBottom: 8 }}>
    <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: col + '26' }}><I name={ic} size={18} color={col} /></View>
    <View style={{ marginLeft: 10, flex: 1 }}>
      <Text style={{ color: C.w, fontWeight: '800', fontSize: 17 }}>{t}</Text>
      {!!sub && <Text style={{ color: C.g, fontSize: 12, marginTop: 1 }}>{sub}</Text>}
    </View>
  </View>
);
const Row = ({ s, i, on, onPress }) => {
  const A = useContext(Ctx);
  const liked = A.likes.includes(s.id);
  return (
    <T onPress={onPress} onLongPress={() => A.openSheet(s)} delayLongPress={350} style={[st.row, { paddingVertical: 7 }, on && { backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 14, marginHorizontal: -8, paddingHorizontal: 8 }]} activeOpacity={0.7}>
      {i !== undefined && (on ? <View style={{ width: 24 }}><I name="stats-chart" size={15} color={C.p1} /></View> : <Text style={{ color: C.g, width: 24, fontWeight: '700' }}>{i + 1}</Text>)}
      <Cover img={s.img} c={s.c} size={54} r={12} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text numberOfLines={1} style={{ color: on ? C.p1 : C.w, fontWeight: '700', fontSize: 15 }}>{s.t}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {s.ult && <View style={{ borderWidth: 0.8, borderColor: 'rgba(226,190,98,0.75)', backgroundColor: 'rgba(226,190,98,0.10)', borderRadius: 5, paddingHorizontal: 5, paddingVertical: 0.5, marginRight: 6 }}><Text style={{ color: '#E8C76F', fontSize: 8.5, fontWeight: '800', letterSpacing: 1.6 }}>ULTRA</Text></View>}
          {!!s.free && <Tag t="LIBRE" col="#7CE3A1" />}
          {!!s.dz && <Tag t="30 S" col="#B467FF" />}
          {A.dl.includes(s.id) && <I name="arrow-down-circle" size={14} color="#7CE3A1" style={{ marginRight: 4 }} />}
          <Text numberOfLines={1} style={{ color: C.g, fontSize: 13, flex: 1 }}>{s.a} · {s.g}</Text>
        </View>
      </View>
      {!!s.dz && <T onPress={() => A.askSong('song', s.t, s.a, s.did)} style={{ borderRadius: 14, borderWidth: 1, borderColor: C.p1, paddingHorizontal: 10, paddingVertical: 4, marginRight: 2 }}><Text style={{ color: C.p1, fontSize: 11.5, fontWeight: '800' }}>Pedir</Text></T>}
      <LikeBtn on={liked} onPress={() => { if (s.x) A.keepExt([s]); A.toggleLike(s.id); }} size={22} off={C.g} />
      <T onPress={() => A.openSheet(s)} style={{ padding: 6 }}><I name="ellipsis-vertical" size={20} color={C.g} /></T>
    </T>
  );
};


// Pantalla de carga ZUNZUNIFY (2.6 s, sin barra ni spinner):
// entra volando desde abajo con zoom, aletea muy rápido, va soltando plumas salteadas y sale volando hacia arriba
const ZW = 520;
const ZH = 456;
const ZP = { f: [261.1, 216.5], b: [270.7, 195.0] };
// Plumas que suelta el zunzún al aletear: posición de salida (fracción del cuerpo), deriva, giro, tamaño y color
const FE = [
  { x: 0.30, y: 0.36, dx: -46, dy: 190, r0: -30, r1: 140, s: 20, c: '#22E58A' },
  { x: 0.20, y: 0.22, dx: -70, dy: 220, r0: 20, r1: -120, s: 16, c: '#B466FF' },
  { x: 0.46, y: 0.52, dx: 30, dy: 170, r0: -60, r1: 100, s: 22, c: '#2BC4A8' },
  { x: 0.34, y: 0.72, dx: -24, dy: 140, r0: 40, r1: -90, s: 15, c: '#B466FF' },
  { x: 0.16, y: 0.44, dx: -58, dy: 200, r0: -10, r1: 160, s: 18, c: '#22E58A' },
  { x: 0.52, y: 0.30, dx: 48, dy: 230, r0: 70, r1: -60, s: 17, c: '#B466FF' },
  { x: 0.27, y: 0.58, dx: -36, dy: 160, r0: -45, r1: 110, s: 21, c: '#22E58A' },
  { x: 0.40, y: 0.14, dx: 20, dy: 240, r0: 15, r1: -150, s: 14, c: '#2BC4A8' },
  { x: 0.56, y: 0.64, dx: 56, dy: 150, r0: -80, r1: 70, s: 19, c: '#B466FF' },
  { x: 0.14, y: 0.30, dx: -44, dy: 210, r0: 55, r1: -100, s: 16, c: '#22E58A' },
];
// Botón redondo: globo terráqueo con símbolo de traducción → elegir Español / English
const LangBtn = ({ style }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <T onPress={() => setOpen(true)} activeOpacity={0.8} style={[{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.24)' }, style]}>
        <I name="language" size={28} color={C.w} />
      </T>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <T activeOpacity={1} onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', paddingHorizontal: 34 }}>
          <View style={{ backgroundColor: C.card, borderRadius: 28, padding: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
              <I name="language" size={26} color={C.p1} />
              <Text style={{ color: C.w, fontSize: 21, fontWeight: '900', marginLeft: 10 }}>Idioma</Text>
            </View>
            {[['es', 'Español', 'ES'], ['en', 'English', 'EN']].map(([k, n, c]) => {
              const on = LANG === k;
              return (
                <T key={k} activeOpacity={0.8} onPress={() => { setLang(k); setOpen(false); }} style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 18, marginBottom: 8, backgroundColor: on ? `rgba(${C.rgb},0.16)` : 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: on ? C.p1 : 'rgba(255,255,255,0.08)' }}>
                  <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' }}>
                    <RNText style={{ color: C.w, fontWeight: '900', fontSize: 13 }}>{c}</RNText>
                  </View>
                  <RNText style={{ color: C.w, fontSize: 17, fontWeight: '700', marginLeft: 14, flex: 1 }}>{n}</RNText>
                  {on && <I name="checkmark-circle" size={24} color={C.p1} />}
                </T>
              );
            })}
          </View>
        </T>
      </Modal>
    </>
  );
};

// ===== Desenfoque real: BlurView (iOS directo; Android con BlurTargetView) =====
// Dos objetivos de desenfoque: BLUR_REF = el fondo de color (tarjetas y paneles dentro de las pantallas)
// y BLUR_SCENE = toda la escena (pantallas + fondo), que usan la barra inferior y el mini reproductor
// para difuminar de verdad lo que pasa por detrás (portadas, textos, listas).
const BLUR_REF = React.createRef();
const BLUR_SCENE = React.createRef();
const GBlur = ({ scene }) => (BlurView && C.skin !== 'none' && C.blur
  ? <BlurView pointerEvents="none" intensity={C.blur} tint="dark" blurTarget={scene && BlurTargetView ? BLUR_SCENE : BLUR_REF} blurMethod="dimezisBlurViewSdk31Plus" style={StyleSheet.absoluteFillObject} />
  : null);
// Vista de cristal: igual que View, pero con desenfoque cuando hay un tema activo. scene = difumina toda la escena
const GView = ({ style, children, scene, ...p }) => (
  <View style={C.skin !== 'none' && C.blur ? [style, { overflow: 'hidden' }] : style} {...p}>
    <GBlur scene={scene} />
    {children}
  </View>
);
// Envuelve fondo + pantallas. Siempre el mismo tipo de vista para no reiniciar las pantallas al cambiar de tema
const SceneTarget = ({ children }) => (BlurTargetView
  ? <BlurTargetView ref={BLUR_SCENE} style={{ flex: 1 }}>{children}</BlurTargetView>
  : <View style={{ flex: 1 }}>{children}</View>);
// ===== Temas: fondo animado, vista previa y pantalla =====
const AuroraLayer = ({ WH }) => {
  const v = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const ls = v.map((a, i) => {
      const l = Animated.loop(Animated.sequence([
        Animated.timing(a, { toValue: 1, duration: 9000 + i * 2500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(a, { toValue: 0, duration: 9000 + i * 2500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]));
      l.start(); return l;
    });
    return () => ls.forEach(l => l.stop());
  }, []);
  const cfg = [[-0.3, -0.05, 1.3, C.p1, 0.42], [0.25, 0.3, 1.4, C.pu, 0.38], [-0.2, 0.62, 1.2, C.p2, 0.34]];
  return cfg.map(([x, y, sz, col, op], i) => (
    <Animated.View key={i} pointerEvents="none" style={{ position: 'absolute', left: x * SW, top: y * WH,
      opacity: v[i].interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }),
      transform: [
        { translateX: v[i].interpolate({ inputRange: [0, 1], outputRange: [-SW * 0.18, SW * 0.22] }) },
        { translateY: v[i].interpolate({ inputRange: [0, 1], outputRange: [WH * 0.04, -WH * 0.07] }) },
        { scale: v[i].interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.15] }) },
      ] }}>
      <SpGlow size={sz * SW} color={col} op={op} id={'au' + i} />
    </Animated.View>
  ));
};
const skinLook = (k, pv) => {
  if (k === 'tinted' || k === 'sunset') return { base: [pv.p1 + '77', pv.bg, (k === 'sunset' ? pv.p2 : pv.pu) + '88'], blobs: [[-0.25, 0.0, 1.2, pv.p1, 0.6], [0.2, 0.42, 1.3, k === 'sunset' ? pv.p2 : pv.pu, 0.55], [-0.2, 0.75, 1.1, k === 'sunset' ? pv.pu : pv.p2, 0.5]] };
  if (k === 'clear') return { base: ['#050608', '#07090C', '#050608'], blobs: [[-0.35, -0.08, 1.0, pv.p1, 0.2], [0.35, 0.7, 1.0, pv.pu, 0.18]] };
  if (k === 'cafe') return { base: ['#1F120A', '#110B07', '#2A180C'], blobs: [[-0.3, -0.04, 1.1, pv.p1, 0.34], [0.3, 0.55, 1.2, pv.p2, 0.3], [-0.2, 0.85, 1.0, pv.pu, 0.14]] };
  if (k === 'orchid') return { base: ['#1C0B2C', '#0F0817', '#2A0F3C'], blobs: [[-0.28, -0.04, 1.15, pv.p1, 0.34], [0.32, 0.5, 1.2, pv.p2, 0.36], [-0.15, 0.82, 1.0, pv.pu, 0.16]] };
  if (k === 'sapphire') return { base: ['#0A1230', '#060A1A', '#0B1538'], blobs: [[-0.3, -0.05, 1.1, pv.p2, 0.38], [0.35, 0.62, 1.1, pv.p1, 0.24]] };
  return { base: ['#0A0C16', '#120F24', '#07080E'], blobs: null };
};
const SkinBackdrop = () => {
  if (SKIN === 'none') return null;
  const WH = Dimensions.get('window').height;
  const { base, blobs } = skinLook(SKIN, C);
  const inner = (
    <>
      <G colors={base} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
      {blobs
        ? blobs.map(([x, y, sz, col, op], i) => <View key={i} style={{ position: 'absolute', left: x * SW, top: y * WH }}><SpGlow size={sz * SW} color={col} op={op} id={'sk' + i} /></View>)
        : <AuroraLayer WH={WH} />}
    </>
  );
  return BlurTargetView
    ? <BlurTargetView ref={BLUR_REF} pointerEvents="none" style={StyleSheet.absoluteFillObject}>{inner}</BlurTargetView>
    : <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>{inner}</View>;
};
const SkinPreview = ({ k, paid }) => {
  const b = paid ? THEMES.paid : THEMES.free;
  const pv = { ...b, bar: b.card, glass: b.card, glassBd: 'rgba(255,255,255,0.08)', ...(SKIN_FX[k] ? SKIN_FX[k](b, paid) : null) };
  const base = k === 'none' ? [pv.bg, pv.bg] : skinLook(k, pv).base;
  const ab = StyleSheet.absoluteFillObject;
  return (
    <View style={{ height: 184, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: pv.glassBd }}>
      <G colors={base} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={ab} />
      {k !== 'none' && (
        <>
          <View style={{ position: 'absolute', left: -50, top: -60 }}><SpGlow size={210} color={pv.p1} op={k === 'clear' ? 0.28 : 0.6} id={`pv${k}a`} /></View>
          <View style={{ position: 'absolute', right: -60, bottom: -70 }}><SpGlow size={230} color={pv.pu} op={k === 'clear' ? 0.22 : 0.55} id={`pv${k}b`} /></View>
        </>
      )}
      <View style={{ padding: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: pv.glass, borderWidth: 1, borderColor: pv.glassBd }} />
          <View style={{ width: 74, height: 8, borderRadius: 4, marginLeft: 8, backgroundColor: 'rgba(255,255,255,0.75)' }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, borderRadius: 16, padding: 10, backgroundColor: pv.glass, borderWidth: 1, borderColor: pv.glassBd }}>
          <G colors={[pv.p1, pv.pu]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 40, height: 40, borderRadius: 12 }} />
          <View style={{ flex: 1, marginLeft: 10 }}>
            <View style={{ width: '70%', height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.85)' }} />
            <View style={{ width: '45%', height: 6, borderRadius: 3, marginTop: 7, backgroundColor: 'rgba(255,255,255,0.4)' }} />
          </View>
          <G colors={[pv.gr[0], pv.gr[1]]} style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }}><I name="play" size={13} color={pv.bg} style={{ marginLeft: 1 }} /></G>
        </View>
      </View>
      <View style={{ position: 'absolute', left: 14, right: 14, bottom: 12, height: 32, borderRadius: 16, backgroundColor: pv.bar, borderWidth: 1, borderColor: pv.glassBd, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
        <G colors={[pv.p1 + '55', pv.pu + '55']} style={{ width: 34, height: 18, borderRadius: 9 }} />
        {[0, 1, 2].map(i => <View key={i} style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.35)' }} />)}
      </View>
    </View>
  );
};
function Themes() {
  const A = useContext(Ctx);
  const paid = A.plan !== 'free';
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 170 }}>
      <Text style={{ color: C.g, lineHeight: 21, marginBottom: 18 }}>Elige cómo se ve Zunzunify. Aplica un tema o vuelve al original cuando quieras.</Text>
      <View style={{ marginBottom: 24 }}>
        <Text style={{ color: C.w, fontSize: 17, fontWeight: '900', letterSpacing: -0.2 }}>Desenfoque</Text>
        <Text style={{ color: C.g, fontSize: 13, lineHeight: 19, marginTop: 4, marginBottom: 12 }}>{BlurView ? 'Cuánto se difuminan las superficies de cristal. Se aplica con los temas de cristal (todos menos Original).' : 'Para activar el desenfoque real instala expo-blur y vuelve a compilar la app.'}</Text>
        <Tabs v={String(BLURLVL)} set={v => setBlurLvl(Number(v))} items={[['0', 'Sin'], ['1', 'Suave'], ['2', 'Medio'], ['3', 'Fuerte']]} />
      </View>
      {SKIN_LIST.map(t => {
        const on = SKIN === t.k;
        return (
          <View key={t.k} style={{ marginBottom: 26 }}>
            <SkinPreview k={t.k} paid={paid} />
            <Text style={{ color: C.w, fontSize: 20, fontWeight: '900', letterSpacing: -0.3, marginTop: 14 }}>{t.n}</Text>
            <Text style={{ color: C.g, fontSize: 13.5, lineHeight: 19, marginTop: 4 }}>{t.d}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
              {on ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: `rgba(${C.rgb},0.16)`, borderWidth: 1, borderColor: C.p1 }}>
                  <I name="checkmark-circle" size={18} color={C.p1} />
                  <Text style={{ color: C.p1, fontWeight: '800', marginLeft: 6 }}>{t.k === 'none' ? 'En uso' : 'Aplicado'}</Text>
                </View>
              ) : (
                <T onPress={() => setSkin(t.k)} activeOpacity={0.85}>
                  <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: 20, paddingHorizontal: 22, paddingVertical: 11 }, st.glow]}>
                    <Text style={{ color: C.bg, fontWeight: '900' }}>Aplicar</Text>
                  </G>
                </T>
              )}
              {on && t.k !== 'none' && (
                <T onPress={() => setSkin('none')} style={[st.pill, { marginLeft: 10 }]}><Text style={{ color: C.w, fontWeight: '700' }}>Quitar tema</Text></T>
              )}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const SPK = Array.from({ length: 18 }, (_, i) => ({ x: ((i * 37 + 9) % 100) / 100, y: ((i * 53 + 17) % 100) / 100, s: 3 + (i % 3) * 2, d: (i * 170) % 1500, c: ['#FFFFFF', '#B466FF', '#22E58A', '#00E5FF'][i % 4] }));
const SpGlow = ({ size, color, op, id }) => (
  <Svg width={size} height={size}>
    <Defs><RG id={id} cx="50%" cy="50%" r="50%"><Stop offset="0" stopColor={color} stopOpacity={op} /><Stop offset="1" stopColor={color} stopOpacity="0" /></RG></Defs>
    <Rect width={size} height={size} fill={`url(#${id})`} />
  </Svg>
);
function Splash() {
  const WH = Dimensions.get('window').height;
  const bw = Math.min(SW * 0.7, 320);
  const bh = (bw * ZH) / ZW;
  const k = bw / ZW;
  const WORD = 'ZUNZUNIFY'.split('');
  const enter = useRef(new Animated.Value(0)).current; // vuelo de entrada en arco
  const fl = useRef(new Animated.Value(0)).current;    // aleteo
  const tr = useRef(new Animated.Value(0)).current;    // temblor del cuerpo
  const hov = useRef(new Animated.Value(0)).current;   // flotación
  const ex = useRef(new Animated.Value(0)).current;    // salida en arco
  const out = useRef(new Animated.Value(1)).current;   // fade final
  const glow = useRef(new Animated.Value(0)).current;  // respiración de luces
  const rings = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const spark = useRef(SPK.map(() => new Animated.Value(0))).current;
  const feat = useRef(FE.map(() => new Animated.Value(0))).current;
  const ltr = useRef(WORD.map(() => new Animated.Value(0))).current;
  const tag = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const nd = { useNativeDriver: true };
    const loops = [];
    const L = a => { const l = Animated.loop(a); loops.push(l); l.start(); return l; };
    L(Animated.sequence([Animated.timing(fl, { toValue: 1, duration: 62, easing: Easing.inOut(Easing.sin), ...nd }), Animated.timing(fl, { toValue: 0, duration: 62, easing: Easing.inOut(Easing.sin), ...nd })]));
    L(Animated.timing(tr, { toValue: 1, duration: 110, easing: Easing.linear, ...nd }));
    L(Animated.sequence([Animated.timing(hov, { toValue: 1, duration: 480, easing: Easing.inOut(Easing.sin), ...nd }), Animated.timing(hov, { toValue: 0, duration: 480, easing: Easing.inOut(Easing.sin), ...nd })]));
    L(Animated.sequence([Animated.timing(glow, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.sin), ...nd }), Animated.timing(glow, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.sin), ...nd })]));
    // 1) vuelo de entrada en arco con inclinación
    Animated.timing(enter, { toValue: 1, duration: 1000, easing: Easing.out(Easing.cubic), ...nd }).start();
    // 2) ondas de sonido que nacen del zunzún
    rings.forEach((r, i) => setTimeout(() => L(Animated.timing(r, { toValue: 1, duration: 2200, easing: Easing.out(Easing.quad), ...nd })), 600 + i * 700));
    // 3) destellos
    spark.forEach((v, i) => setTimeout(() => L(Animated.sequence([Animated.timing(v, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.sin), ...nd }), Animated.timing(v, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.sin), ...nd })])), SPK[i].d));
    // 4) plumas
    FE.forEach((f, i) => Animated.timing(feat[i], { toValue: 1, duration: 950, delay: 600 + i * 150, easing: Easing.out(Easing.quad), ...nd }).start());
    // 5) el nombre aparece letra por letra y luego el lema
    Animated.sequence([Animated.delay(1150), Animated.stagger(75, ltr.map(v => Animated.spring(v, { toValue: 1, friction: 6, tension: 110, ...nd })))]).start();
    Animated.timing(tag, { toValue: 1, duration: 600, delay: 2150, easing: Easing.out(Easing.quad), ...nd }).start();
    // 6) el zunzún sale en arco hacia arriba y se funde con el Home
    Animated.timing(ex, { toValue: 1, duration: 600, delay: 3050, easing: Easing.in(Easing.cubic), ...nd }).start();
    Animated.timing(out, { toValue: 0, duration: 450, delay: 3350, easing: Easing.inOut(Easing.quad), ...nd }).start();
    return () => loops.forEach(l => l.stop());
  }, []);
  const wing = (src, pv, ang, sy) => {
    const dx = pv[0] * k - bw / 2;
    const dy = pv[1] * k - bh / 2;
    return (
      <Animated.Image source={{ uri: src }} style={{ position: 'absolute', left: 0, top: 0, width: bw, height: bh,
        transform: [{ translateX: dx }, { translateY: dy }, { rotate: ang }, { scaleY: sy }, { translateX: -dx }, { translateY: -dy }] }} />
    );
  };
  const angF = fl.interpolate({ inputRange: [0, 1], outputRange: ['-22deg', '14deg'] });
  const syF = fl.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.06] });
  const angB = fl.interpolate({ inputRange: [0, 1], outputRange: ['14deg', '-18deg'] });
  const syB = fl.interpolate({ inputRange: [0, 1], outputRange: [1.05, 0.82] });
  const five = [0, 0.25, 0.5, 0.75, 1];
  const shx = tr.interpolate({ inputRange: five, outputRange: [-1.4, 1.6, -1.1, 1.3, -1.4] });
  const shy = tr.interpolate({ inputRange: five, outputRange: [1.1, -1.3, 1.4, -1, 1.1] });
  const shr = tr.interpolate({ inputRange: five, outputRange: ['-0.7deg', '0.8deg', '-0.5deg', '0.7deg', '-0.7deg'] });
  const ringSize = bw * 0.7;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Animated.View style={{ flex: 1, opacity: out }}>
        <G colors={['#0B0C18', '#150B2B', C.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ ...StyleSheet.absoluteFillObject }} />
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -SW * 0.25, left: -SW * 0.35, opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }), transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] }) }] }}>
          <SpGlow size={SW * 1.3} color="#B466FF" op={0.55} id="gA" />
        </Animated.View>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', bottom: -SW * 0.3, right: -SW * 0.35, opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }), transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [1.08, 0.92] }) }] }}>
          <SpGlow size={SW * 1.3} color="#22E58A" op={0.4} id="gB" />
        </Animated.View>
        {SPK.map((q, i) => (
          <Animated.View key={i} pointerEvents="none" style={{ position: 'absolute', left: q.x * SW, top: q.y * WH, opacity: spark[i], transform: [{ scale: spark[i].interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }] }}>
            <Svg width={q.s * 3} height={q.s * 3} viewBox="0 0 24 24"><Path d={SPARK} fill={q.c} /></Svg>
          </Animated.View>
        ))}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: bw, height: bh }}>
            {rings.map((r, i) => (
              <Animated.View key={i} pointerEvents="none" style={{ position: 'absolute', left: (bw - ringSize) / 2, top: (bh - ringSize) / 2, width: ringSize, height: ringSize, borderRadius: ringSize / 2, borderWidth: 2, borderColor: i % 2 ? '#B466FF' : '#22E58A',
                opacity: r.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.55, 0] }),
                transform: [{ scale: r.interpolate({ inputRange: [0, 1], outputRange: [0.5, 2.3] }) }] }} />
            ))}
            {FE.map((f, i) => {
              const pp = feat[i];
              return (
                <Animated.View key={i} pointerEvents="none" style={{ position: 'absolute', left: f.x * bw - f.s / 2, top: f.y * bh - f.s * 0.9,
                  opacity: pp.interpolate({ inputRange: [0, 0.12, 0.7, 1], outputRange: [0, 1, 1, 0] }),
                  transform: [
                    { translateX: pp.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, f.dx * 0.2 + 12, f.dx * 0.5 - 10, f.dx * 0.8 + 8, f.dx] }) },
                    { translateY: pp.interpolate({ inputRange: [0, 1], outputRange: [0, f.dy] }) },
                    { rotate: pp.interpolate({ inputRange: [0, 1], outputRange: [f.r0 + 'deg', f.r1 + 'deg'] }) },
                    { scale: pp.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
                  ] }}>
                  <Svg width={f.s} height={f.s * 1.8} viewBox="0 0 20 36">
                    <Path d="M10 1 C18 9 18 24 10 33 C2 24 2 9 10 1 Z" fill={f.c} />
                    <Path d="M10 5 L10 36" stroke="#0B0C18" strokeOpacity="0.45" strokeWidth="1.2" fill="none" />
                  </Svg>
                </Animated.View>
              );
            })}
            <Animated.View style={{ width: bw, height: bh, opacity: enter.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 1] }),
              transform: [
                { translateX: enter.interpolate({ inputRange: [0, 0.6, 1], outputRange: [-SW * 0.85, -SW * 0.08, 0] }) },
                { translateY: enter.interpolate({ inputRange: [0, 0.6, 1], outputRange: [WH * 0.5, -WH * 0.05, 0] }) },
                { rotate: enter.interpolate({ inputRange: [0, 0.6, 1], outputRange: ['-26deg', '9deg', '0deg'] }) },
                { scale: enter.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.3, 1.06, 1] }) },
                { translateX: ex.interpolate({ inputRange: [0, 1], outputRange: [0, SW * 0.9] }) },
                { translateY: ex.interpolate({ inputRange: [0, 1], outputRange: [0, -WH * 0.9] }) },
                { rotate: ex.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '24deg'] }) },
                { scale: ex.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }) },
                { translateY: hov.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) },
                { translateX: shx }, { translateY: shy }, { rotate: shr },
              ] }}>
              {wing(ZIMG.wb, ZP.b, angB, syB)}
              <Image source={{ uri: ZIMG.body }} style={{ position: 'absolute', left: 0, top: 0, width: bw, height: bh }} />
              {wing(ZIMG.wf, ZP.f, angF, syF)}
            </Animated.View>
          </View>
          <View style={{ flexDirection: 'row', marginTop: 26 }}>
            {WORD.map((ch, i) => (
              <Animated.Text key={i} style={{ color: i >= 6 ? C.p1 : '#fff', fontSize: 34, fontWeight: '900', letterSpacing: 4, opacity: ltr[i],
                transform: [{ translateY: ltr[i].interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }, { scale: ltr[i].interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] }}>{ch}</Animated.Text>
            ))}
          </View>
          <Animated.Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 15, fontWeight: '600', marginTop: 8, letterSpacing: 0.6, opacity: tag, transform: [{ translateY: tag.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>{trS('Tu música vuela contigo')}</Animated.Text>
        </View>
      </Animated.View>
    </View>
  );
}

// Login estilo Spotify 2026: bienvenida con dos botones → opciones de acceso → formulario paso a paso
function Login(props) {
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <SkinBackdrop />
      <LoginInner {...props} />
      <View pointerEvents="box-none" style={{ position: 'absolute', top: TOP + 6, right: 18 }}><LangBtn /></View>
    </View>
  );
}
function LoginInner({ auth, notice, clearNotice }) {
  const [scr, setScr] = useState('welcome'); // welcome | in | up | confirm | forgot | reset
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(''); // acción en curso
  const lock = useRef(false);
  const run = async (tag, fn) => {
    if (lock.current) return;
    lock.current = true; setErr(''); setInfo(''); clearNotice(); setBusy(tag);
    let e = null;
    try { e = await fn(); } catch (x) { e = String((x && x.message) || x); }
    lock.current = false; setBusy(''); if (e) setErr(e);
  };
  const go = s => { if (lock.current) return; setErr(''); setInfo(''); setPass(''); setCode(''); setShow(false); clearNotice(); setScr(s); };
  const toConfirm = msg => { setCode(''); setScr('confirm'); setInfo(msg); };
  const doIn = () => run('main', async () => {
    const r = await auth.signIn(email, pass);
    if (r === 'confirm') { const e = await auth.resend(email); toConfirm(e ? '' : 'Te enviamos un código nuevo para confirmar tu correo.'); return e; }
    return r;
  });
  const doUp = () => run('main', async () => {
    const r = await auth.signUp(name, email, pass);
    if (r === 'confirm') { toConfirm('Te enviamos un código a tu correo.'); return null; }
    return r;
  });
  const doConfirm = () => run('main', () => auth.confirm(email, code));
  const doResend = () => run('alt', async () => { const e = await auth.resend(email); if (!e) setInfo('Código enviado. Revisa también la carpeta de spam.'); return e; });
  const doForgot = () => run('main', async () => {
    const e = await auth.recover(email);
    if (e) return e;
    setCode(''); setPass(''); setScr('reset'); setInfo('Si ese correo tiene una cuenta, recibirás un código.');
    return null;
  });
  const doReset = () => run('main', () => auth.reset(email, code, pass));
  const doGoogle = () => run('google', () => auth.google());

  const inp = { backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', paddingHorizontal: 14, height: 52, color: C.w, fontSize: 16 };
  const ttl = { color: C.w, fontSize: 28, fontWeight: '900', marginTop: 14, marginBottom: 26, lineHeight: 34 };
  // Botón de contorno con icono a la izquierda y texto centrado
  const ob = (icon, t, onPress) => (
    <T onPress={onPress} disabled={!!busy} activeOpacity={0.8} style={{ height: 52, borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 12, opacity: busy ? 0.6 : 1 }}>
      {!!icon && <View style={{ position: 'absolute', left: 20 }}>{icon}</View>}
      <Text style={{ color: C.w, fontWeight: '800', fontSize: 15 }}>{t}</Text>
    </T>
  );
  const fld = (label, child) => (
    <View style={{ marginBottom: 18 }}>
      <Text style={{ color: C.w, fontWeight: '800', fontSize: 14, marginBottom: 8 }}>{label}</Text>
      {child}
    </View>
  );
  const emailFld = fld('Correo', <TextInput value={email} onChangeText={setEmail} placeholder="tucorreo@ejemplo.com" placeholderTextColor={C.g} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" style={inp} />);
  const passFld = (label, onSubmit) => fld(label, (
    <View style={[inp, { flexDirection: 'row', alignItems: 'center', paddingRight: 6 }]}>
      <TextInput value={pass} onChangeText={setPass} placeholder={label} placeholderTextColor={C.g} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} onSubmitEditing={onSubmit} style={{ flex: 1, color: C.w, fontSize: 16, height: 50 }} />
      <T onPress={() => setShow(v => !v)} style={{ padding: 8 }}><I name={show ? 'eye-off-outline' : 'eye-outline'} size={22} color={C.g} /></T>
    </View>
  ));
  const codeFld = fld('Código del correo', <TextInput value={code} onChangeText={v => setCode(v.replace(/\D/g, '').slice(0, 10))} placeholder="Código" placeholderTextColor={C.g} keyboardType="number-pad" style={[inp, { letterSpacing: 4, fontSize: 20 }]} />);
  const msgs = (
    <>
      {!!info && <Text style={{ color: C.p1, marginBottom: 12, textAlign: 'center' }}>{info}</Text>}
      {!!(err || notice) && <Text selectable style={{ color: '#FF7A7A', marginBottom: 12, textAlign: 'center' }}>{err || notice}</Text>}
    </>
  );
  const main = (t, onPress) => <Btn off={!!busy} onPress={onPress}><BT t={busy === 'main' ? 'Un momento…' : t} /></Btn>;
  const link = (t, onPress) => <T onPress={onPress} disabled={!!busy} style={{ alignSelf: 'center', paddingVertical: 14 }}><Text style={{ color: C.w, fontSize: 15, fontWeight: '800' }}>{t}</Text></T>;
  const sc = { padding: 24, paddingTop: TOP + 6, paddingBottom: 40, flexGrow: 1 };

  if (scr === 'welcome') {
    return (
      <ScrollView style={st.fill} contentContainerStyle={{ paddingHorizontal: 24, paddingTop: TOP + 10, paddingBottom: 24, flexGrow: 1 }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 260 }}>
          <ZunzunLogo size={Math.min(SW * 0.58, 240)} />
          <Text style={{ color: C.w, fontSize: 30, fontWeight: '900', textAlign: 'center', lineHeight: 37, marginTop: 26, marginBottom: 20 }}>Tu música vuela contigo</Text>
        </View>
        {msgs}
        {ob(<GoogleLogo size={22} />, busy === 'google' ? 'Abriendo Google…' : 'Entrar con Google', doGoogle)}
        <Btn off={!!busy} onPress={() => go('in')}><BT t="Entrar con Zunzunify" /></Btn>
        <View style={{ height: 12 }} />
        {ob(null, 'Crear cuenta', () => go('up'))}
        {link('¿Olvidaste tu contraseña?', () => go('forgot'))}
      </ScrollView>
    );
  }

  return (
    <ScrollView style={st.fill} contentContainerStyle={sc} keyboardShouldPersistTaps="handled">
      <T onPress={() => go('welcome')} style={{ alignSelf: 'flex-start', padding: 6, marginLeft: -6 }}><I name="arrow-back" size={28} color={C.w} /></T>
      {scr === 'in' && (
        <>
          <Text style={ttl}>Entrar con Zunzunify</Text>
          {emailFld}
          {passFld('Contraseña', doIn)}
          {msgs}
          {main('Entrar', doIn)}
        </>
      )}
      {scr === 'up' && (
        <>
          <Text style={ttl}>Crear cuenta</Text>
          {fld('Tu nombre', <TextInput value={name} onChangeText={setName} maxLength={80} placeholder="Cómo quieres que te llamemos" placeholderTextColor={C.g} style={inp} />)}
          {emailFld}
          {passFld('Contraseña', doUp)}
          {msgs}
          {main('Crear cuenta', doUp)}
        </>
      )}
      {scr === 'confirm' && (
        <>
          <Text style={ttl}>Confirma tu correo</Text>
          <Text style={{ color: C.g, marginBottom: 18 }}>{email.trim().toLowerCase()}</Text>
          {codeFld}
          {msgs}
          {main('Confirmar', doConfirm)}
          {link('Enviar otro código', doResend)}
        </>
      )}
      {scr === 'forgot' && (
        <>
          <Text style={ttl}>Recuperar contraseña</Text>
          {emailFld}
          {msgs}
          {main('Enviar código', doForgot)}
        </>
      )}
      {scr === 'reset' && (
        <>
          <Text style={ttl}>Contraseña nueva</Text>
          {codeFld}
          {passFld('Contraseña nueva', doReset)}
          {msgs}
          {main('Guardar y entrar', doReset)}
          {link('Pedir otro código', () => go('forgot'))}
        </>
      )}
    </ScrollView>
  );
}

// Tarjeta de playlist/mix con botón para guardarla en la biblioteca
const MixCard = ({ k, size = 148 }) => {
  const A = useContext(Ctx);
  const x = listOf(A, k);
  const on = A.saved.includes(k);
  return (
    <View style={{ width: size }}>
      <T onPress={() => A.push('list', k)} activeOpacity={0.85}>
        <G colors={[x.c, x.c + '99', C.card]} locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: 18, padding: 12, justifyContent: 'space-between', overflow: 'hidden' }}>
          <I name={x.ic || 'musical-notes'} size={26} color="#fff" />
          <View>
            <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 9, fontWeight: '900', letterSpacing: 1.6 }}>ZUNZUNIFY</Text>
            <Text numberOfLines={3} style={{ color: '#fff', fontWeight: '900', fontSize: 16, marginTop: 3 }}>{x.t}</Text>
          </View>
        </G>
      </T>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
        <Text numberOfLines={2} style={{ color: C.g, fontSize: 12, flex: 1 }}>{x.songs.length ? `${x.songs.length} canciones` : 'Se llena con tu actividad'}</Text>
        <T onPress={() => A.toggleSaved(k)} style={{ padding: 5 }} accessibilityLabel={on ? 'Quitar de la biblioteca' : 'Añadir a la biblioteca'}>
          <I name={on ? 'checkmark-circle' : 'add-circle-outline'} size={26} color={on ? C.p1 : C.w} />
        </T>
      </View>
    </View>
  );
};
const MixRail = ({ keys }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
    {keys.map(k => <MixCard key={k} k={k} />)}
  </ScrollView>
);
const RecoList = ({ n = 5 }) => {
  const A = useContext(Ctx);
  const r = recommend(A, n);
  const q = r.map(x => x.s);
  return (
    <View style={{ paddingHorizontal: 20 }}>
      {r.map(x => (
        <View key={x.s.id}>
          <Row s={x.s} on={A.cur?.id === x.s.id} onPress={() => A.play(q, x.s.id, 'Recomendado para ti')} />
          <Text style={{ color: C.p1, fontSize: 11, marginLeft: 66, marginTop: -4, marginBottom: 4 }}>{x.why}</Text>
        </View>
      ))}
    </View>
  );
};
const RateStars = ({ id }) => {
  const A = useContext(Ctx);
  const v = A.rt[id] || 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
      <Text style={{ color: C.w, fontWeight: '700', fontSize: 16, flex: 1 }}>Tu valoración</Text>
      {[1, 2, 3, 4, 5].map(n => (
        <T key={n} onPress={() => A.rate(id, n === v ? 0 : n)} style={{ padding: 4 }} accessibilityLabel={`${n} estrellas`}>
          <I name={n <= v ? 'star' : 'star-outline'} size={26} color={n <= v ? '#F2C14E' : C.g} />
        </T>
      ))}
    </View>
  );
};

// Pantalla "Mixes y rankings"
function Charts({ g }) {
  const A = useContext(Ctx);
  const have = genresOf(A.avail);
  const [sel, setSel] = useState(g || have[0] || 'Salsa');
  const rest = ALL_GEN.filter(x => !have.includes(x));
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 190 }}>
      <Text style={{ color: C.g, paddingHorizontal: 20, fontSize: 13 }}>{A.charts ? 'Rankings con la actividad de toda la comunidad.' : 'Por ahora los rankings usan tu actividad en este teléfono.'} Toca + para guardar una lista en tu biblioteca.</Text>
      <Sh t="Playlists oficiales" />
      <MixRail keys={['of:heard', 'of:liked', 'of:rated', 'foryou']} />
      <Sh t="Mixes por género" />
      {have.length ? <MixRail keys={have.map(x => 'gm:' + x)} /> : <Text style={{ color: C.g, paddingHorizontal: 20 }}>Todavía no hay canciones.</Text>}
      {have.length > 0 && (
        <>
          <Sh t="Rankings por género" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 8, marginBottom: 12 }}>
            {have.map(x => <Chip key={x} on={sel === x} t={x} onPress={() => setSel(x)} />)}
          </ScrollView>
          <MixRail keys={['gm:' + sel, 'gh:' + sel, 'gl:' + sel, 'gr:' + sel]} />
        </>
      )}
      <Sh t="Recomendado para ti" />
      <RecoList n={8} />
      {rest.length > 0 && (
        <>
          <Sh t="Más géneros" />
          <Text style={{ color: C.g, paddingHorizontal: 20, marginBottom: 10, fontSize: 13 }}>Su mix aparece solo cuando haya música de ese género.</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 20, gap: 8 }}>
            {rest.map(x => (
              <View key={x} style={{ borderRadius: 18, borderWidth: 1, borderColor: gcol(x) + '88', paddingHorizontal: 13, paddingVertical: 8 }}><Text style={{ color: C.g, fontWeight: '700', fontSize: 12 }}>{x}</Text></View>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function Home() {
  const A = useContext(Ctx);
  const [f, setF] = useState('all');
  const unread = newsOf(A).some(x => !A.seen.includes(x.id));
  const rep = listOf(A, 'repeat').songs;
  const l = A.avail;
  const rec = A.recents.map(id => A.songs.find(s => s.id === id)).filter(s => s && l.includes(s));
  const arts = [...new Set(l.map(s => s.a))];
  const mixes = MIX.map(m => ({ ...m, q: l.filter(m.f) })).filter(m => m.q.length);
  const top5 = l.slice(0, 5);
  const tiles = [
    { t: 'Canciones que te gustan', c: '#7B5CFF', ic: 'heart', go: () => A.push('list', 'likes') },
    ...(rec.length ? rec : l).slice(0, 5).map(s => ({ t: s.t, c: s.c, go: () => A.play(l, s.id, 'Inicio') })),
  ];
  const tint = tiles[1]?.c || '#7B5CFF';
  return (
    <View style={st.fill}>
      <G colors={[tint + '99', C.bg]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 320 }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 190 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: TOP, paddingBottom: 10, zIndex: 20 }}>
          <T onPress={() => A.push('profile')} style={{ marginRight: 12 }}><Avatar size={42} /></T>
          <View style={{ flex: 1, zIndex: 20 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text numberOfLines={1} style={{ color: C.g, fontSize: 13, fontWeight: '600' }}>{greet()}</Text>
              <GreetIcon size={16} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 1, zIndex: 20 }}>
              <Text numberOfLines={1} style={{ color: C.w, fontSize: 19, fontWeight: '800', flexShrink: 1 }}>{A.me.name}</Text>
              {isVer(A.me) && <View style={{ marginLeft: 6, width: 18, height: 18 }}><VerifiedBadge size={18} quiet gold={isGold(A.me)} /></View>}
            </View>
          </View>
          <IBtn name="notifications-outline" onPress={() => A.push('news')} badge={unread ? <View style={{ position: 'absolute', top: 8, right: 9, width: 9, height: 9, borderRadius: 5, backgroundColor: C.pu, borderWidth: 1.5, borderColor: C.bg }} /> : null} />
          {['a_pro', 'a_star'].includes(A.aplan)
            ? <IBtn name="studio" onPress={() => A.push('artistPanel')} color={C.p1} />
            : <IBtn name="artist-plans" onPress={() => A.push('plans')} color={C.p1} />}
          <IBtn name="paint-roller" onPress={() => A.push('themes')} color={C.p1} style={{ borderColor: C.p1 + '77', backgroundColor: C.p1 + '1F' }} />
          <IBtn name="time-outline" onPress={() => A.push('history')} />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginBottom: 12 }}>
          {[['all', 'Todo'], ['mixes', 'Mixes'], ['artists', 'Artistas']].map(([k, t]) => <Chip key={k} on={f === k} t={t} onPress={() => setF(k)} />)}
        </View>
        <Off />
        {l.length === 0 && <Text style={{ color: C.g, padding: 20 }}>No tienes canciones descargadas. Con Premium puedes descargar y escuchar sin internet.</Text>}
        {A.aplan === 'a_star' && <StarBanner />}
        {l.length > 0 && (
          <>
            {f === 'all' && (
              <T activeOpacity={0.92} onPress={() => A.play(l, l[0].id, 'Inicio')} style={{ marginHorizontal: 20, marginBottom: 18 }}>
                <G colors={[C.pu, C.p2, C.bg]} locations={[0, 0.7, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 26, padding: 22, minHeight: 156, overflow: 'hidden', shadowColor: C.pu, shadowOpacity: 0.45, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 12 }}>
                  <View style={{ position: 'absolute', top: -60, right: -40, width: 190, height: 190, borderRadius: 95, backgroundColor: 'rgba(255,255,255,0.12)' }} />
                  <View style={{ position: 'absolute', bottom: -70, right: 40, width: 140, height: 140, borderRadius: 70, backgroundColor: 'rgba(255,255,255,0.07)' }} />
                  <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 11, fontWeight: '800', letterSpacing: 2 }}>MIX DEL DÍA</Text>
                  <Text style={{ color: '#fff', fontSize: 27, fontWeight: '900', marginTop: 6, letterSpacing: -0.6, lineHeight: 31 }}>Tu música cubana,{'\n'}lista para ti</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 18 }}>
                    <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}><I name="play" size={22} color="#000" style={{ marginLeft: 2 }} /></View>
                    <Text style={{ color: 'rgba(255,255,255,0.9)', marginLeft: 12, fontWeight: '700' }}>{l.length} canciones</Text>
                  </View>
                </G>
              </T>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16 }}>
              {tiles.map((x, i) => (
                <T key={i} onPress={x.go} style={{ width: '50%', padding: 4 }} activeOpacity={0.8}>
                  <GView style={st.tile}>
                    <Cover c={x.c} size={56} r={0} ic={x.ic} />
                    <Text numberOfLines={2} style={{ color: C.w, fontWeight: '700', fontSize: 12, flex: 1, marginHorizontal: 8 }}>{x.t}</Text>
                  </GView>
                </T>
              ))}
            </View>

            {f !== 'artists' && (
              <>
                <Sh t="Playlists oficiales" onMore={() => A.push('charts')} />
                <MixRail keys={['of:heard', 'of:liked', 'of:rated']} />
                <Sh t="Recomendado para ti" onMore={() => A.push('list', 'foryou')} />
                <RecoList n={f === 'mixes' ? 10 : 5} />
                <Sh t="Mixes por género" onMore={() => A.push('charts')} />
                <MixRail keys={genresOf(l).slice(0, 10).map(g => 'gm:' + g)} />
                <Sh t="Hecho para ti" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
                  <Card c="#8338EC" label="Descubrimiento semanal" sub="Canciones nuevas para ti cada semana" onPress={() => A.push('list', 'weekly')} />
                  {mixes.map(m => <Card key={m.id} c={m.c} label={m.n} sub={subOf(m.q)} onPress={() => A.push('list', 'mix:' + m.id)} />)}
                </ScrollView>
              </>
            )}

            {f === 'all' && rec.length > 0 && (
              <>
                <Sh t="Escuchado recientemente" onMore={() => A.push('list', 'rec')} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
                  {rec.slice(0, 8).map(s => <Card key={s.id} img={s.img} c={s.c} t={s.t} sub={s.a} size={120} onPress={() => A.play(rec, s.id, 'Escuchado recientemente')} />)}
                </ScrollView>
              </>
            )}

            {f === 'all' && rep.length >= 3 && (
              <>
                <Sh t="En repetición" onMore={() => A.push('list', 'repeat')} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
                  {rep.slice(0, 8).map(s => <Card key={s.id} img={s.img} c={s.c} t={s.t} sub={s.a} size={120} onPress={() => A.play(rep, s.id, 'En repetición')} />)}
                </ScrollView>
              </>
            )}

            {f !== 'mixes' && (
              <>
                <Sh t="Artistas cubanos" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}>
                  {arts.map(a => (
                    <T key={a} onPress={() => A.push('artist', a)} style={{ width: 96, alignItems: 'center' }}>
                      <Cover c={l.find(s => s.a === a).c} size={92} r={46} ic="person" />
                      <Text numberOfLines={2} style={{ color: C.w, fontSize: 12, textAlign: 'center', marginTop: 6 }}>{a}</Text>
                      <Text style={{ color: C.g, fontSize: 11 }}>Artista</Text>
                    </T>
                  ))}
                </ScrollView>
              </>
            )}

            {f === 'all' && A.freeHome.free.length > 0 && (
              <>
                <Sh t="Música libre" />
                <Text style={{ color: C.g, fontSize: 12.5, paddingHorizontal: 20, marginTop: -6, marginBottom: 12 }}>Canciones completas y gratis, con licencia libre</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}>
                  {A.freeHome.free.map(x => <Card key={x.id} c={x.c} img={x.img} t={x.t} sub={x.a} size={140} onPress={() => A.play(A.freeHome.free, x.id, 'Música libre')} />)}
                </ScrollView>
              </>
            )}
            {f === 'all' && A.freeHome.dz.length > 0 && (
              <>
                <Sh t="Descubre en Deezer" />
                <Text style={{ color: C.g, fontSize: 12.5, paddingHorizontal: 20, marginTop: -6, marginBottom: 12 }}>Vistas previas de 30 s. Si te gusta, pídela</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}>
                  {A.freeHome.dz.map(x => <Card key={x.id} c={x.c} img={x.img} t={x.t} sub={x.a} size={140} onPress={() => A.play(A.freeHome.dz, x.id, 'Deezer')} />)}
                </ScrollView>
              </>
            )}

            {f !== 'artists' && (
              <>
                <Sh t="Playlists" />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16 }}>
                  {PL.map(p => {
                    const q = l.filter(p.f);
                    return q.length ? (
                      <T key={p.n} onPress={() => A.push('list', 'pl:' + p.n)} style={{ width: '50%', padding: 4 }}>
                        <G colors={p.c} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 18, padding: 14, height: 108, justifyContent: 'flex-end', overflow: 'hidden' }}>
                          <View style={{ position: 'absolute', top: 12, right: 12 }}><I name="musical-notes" size={26} color="rgba(255,255,255,0.75)" /></View>
                          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>{p.n}</Text>
                          <Text style={{ color: '#ffffffcc', fontSize: 12 }}>{q.length} canciones</Text>
                        </G>
                      </T>
                    ) : null;
                  })}
                </View>
              </>
            )}

            {f !== 'mixes' && (
              <>
                <Sh t="Top Cuba" onMore={() => A.push('list', 'top')} />
                <View style={{ paddingHorizontal: 20 }}>
                  {top5.map((s, i) => <Row key={s.id} s={s} i={i} on={A.cur?.id === s.id} onPress={() => A.play(top5, s.id, 'Top Cuba')} />)}
                </View>
              </>
            )}

            {f === 'all' && (
              <>
                <Sh t="Explora por género" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
                  {GEN.map(g => (
                    <T key={g} onPress={() => { A.setQ(g); A.setTab('search'); }}>
                      <G colors={[GCOL[g] || C.p2, C.card]} style={{ width: 136, height: 86, borderRadius: 18, padding: 12, justifyContent: 'flex-end' }}>
                        <Text style={{ color: '#fff', fontWeight: '800' }}>{g}</Text>
                      </G>
                    </T>
                  ))}
                </ScrollView>
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Search() {
  const A = useContext(Ctx);
  const { query: q, setQ, hist, setHist } = A;
  const [fl, setFl] = useState('all');
  const [dz, setDz] = useState({ tracks: [], albums: [] });
  const [reqd, setReqd] = useState([]);
  const [ext, setExt] = useState([]);
  useEffect(() => {
    const kk = q.trim();
    if (kk.length < 2 || A.offline) { setExt([]); return undefined; }
    let on = true;
    const t = setTimeout(async () => { const [jm, fm, ar] = await Promise.all([jmFetch(kk, 20), fmFetch(kk, 10), arFetch(kk, 20)]); if (on) setExt([...jm, ...fm, ...ar]); }, 650);
    return () => { on = false; clearTimeout(t); };
  }, [q, A.offline]);
  useEffect(() => { AsyncStorage.getItem(REQKEY).then(v => { if (v) setReqd(JSON.parse(v)); }).catch(() => {}); }, []);
  useEffect(() => {
    const kk = q.trim();
    if (kk.length < 2 || A.offline) { setDz({ tracks: [], albums: [] }); return; }
    let on = true;
    const t = setTimeout(async () => { const r = await dzSearch(kk); if (on) setDz(r); }, 600);
    return () => { on = false; clearTimeout(t); };
  }, [q, A.offline]);
  const ask = async (kind, title, artist, did) => {
    const key = `${kind}|${normT(artist)}|${normT(title)}`;
    if (reqd.includes(key)) return A.toast('Ya lo pediste');
    const ok = await A.askSong(kind, title, artist, did);
    if (ok) { const n = [key, ...reqd].slice(0, 200); setReqd(n); AsyncStorage.setItem(REQKEY, JSON.stringify(n)).catch(() => {}); }
  };
  const dzT = dz.tracks.filter(x => !A.songs.some(s => normT(s.t) === normT(x.title) && normT(s.a) === normT(x.artist)));
  const dzA = dz.albums.filter(x => !A.songs.some(s => normT(s.al) === normT(x.title) && normT(s.a) === normT(x.artist)));
  const reqRow = (kind, x) => {
    const done = reqd.includes(`${kind}|${normT(x.artist)}|${normT(x.title)}`);
    return (
      <View key={kind + x.did} style={st.row}>
        {x.img ? <Image source={{ uri: x.img }} style={{ width: 48, height: 48, borderRadius: 8 }} /> : <Cover c={C.p2} size={48} r={8} ic="musical-notes" />}
        <View style={{ marginLeft: 12, flex: 1 }}>
          <Text numberOfLines={1} style={{ color: C.w, fontWeight: '700' }}>{x.title}</Text>
          <Text numberOfLines={1} style={{ color: C.g, fontSize: 12 }}>{kind === 'album' ? 'Álbum · ' : ''}{x.artist}</Text>
        </View>
        <T onPress={() => ask(kind, x.title, x.artist, x.did)} disabled={done} style={[st.chip, { paddingVertical: 6, paddingHorizontal: 12, borderWidth: 1, borderColor: done ? C.g : C.p1 }]}>
          <Text style={{ color: done ? C.g : C.p1, fontSize: 12, fontWeight: '800' }}>{done ? 'Pedido ✓' : kind === 'album' ? 'Pedir álbum' : 'Pedir canción'}</Text>
        </T>
      </View>
    );
  };
  const k = q.trim().toLowerCase();
  const songsR = k ? A.avail.filter(s => [s.t, s.a, s.g].some(x => x.toLowerCase().includes(k))) : [];
  const artsR = k ? [...new Set(A.avail.filter(s => s.a.toLowerCase().includes(k) || s.g.toLowerCase().includes(k)).map(s => s.a))] : [];
  const save = () => k && setHist(h => [q.trim(), ...h.filter(x => x !== q.trim())].slice(0, 8));
  const best = artsR.length && A.avail.find(s => s.a.toLowerCase() === k) ? { art: artsR.find(a => a.toLowerCase() === k) } : songsR[0] ? { song: songsR[0] } : null;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingTop: TOP, paddingBottom: 190 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
        <T onPress={() => A.push('profile')}><Avatar size={36} /></T>
        <Text style={{ color: C.w, fontSize: 30, fontWeight: '900', letterSpacing: -0.8, marginLeft: 12 }}>Buscar</Text>
      </View>
      <View style={[st.input, { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.09)', borderRadius: 26, borderWidth: 1, borderColor: `rgba(${C.rgb},0.35)`, paddingHorizontal: 16 }]}>
        <I name="search" size={22} color={C.p1} />
        <TextInput value={q} onChangeText={setQ} onSubmitEditing={save} onBlur={save} placeholder="¿Qué quieres escuchar?" placeholderTextColor={C.g} style={{ flex: 1, color: C.w, marginLeft: 8 }} />
        {!!q && <T onPress={() => setQ('')}><I name="close-circle" size={20} color={C.g} /></T>}
      </View>
      {A.offline && <Text style={{ color: C.p1, marginTop: 10 }}>Offline: buscando solo en tus descargas.</Text>}

      {!k ? (
        <>
          {hist.length > 0 && (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 18, marginHorizontal: 4 }}>
                <Text style={{ color: C.w, fontWeight: '800', fontSize: 18 }}>Búsquedas recientes</Text>
                <T onPress={() => setHist([])}><Text style={{ color: C.p1 }}>Borrar todo</Text></T>
              </View>
              {hist.map(h => (
                <View key={h} style={[st.row, { paddingVertical: 4 }]}>
                  <T onPress={() => setQ(h)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
                    <I name="time-outline" size={20} color={C.g} /><Text style={{ color: C.w, marginLeft: 12 }}>{h}</Text>
                  </T>
                  <T onPress={() => setHist(x => x.filter(y => y !== h))} style={{ padding: 8 }}><I name="close" size={20} color={C.g} /></T>
                </View>
              ))}
            </>
          )}
          <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginTop: 20, marginBottom: 8, marginLeft: 4 }}>Para tu momento</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 4 }}>
            {MOODS.map(m => (
              <T key={m.id} onPress={() => A.push('list', 'mood:' + m.id)}>
                <G colors={[m.c, m.c + '88', C.card]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 136, height: 86, borderRadius: 18, padding: 12, justifyContent: 'flex-end' }}>
                  <Text style={{ color: '#fff', fontWeight: '800' }}>{m.n}</Text>
                </G>
              </T>
            ))}
            <T onPress={() => A.push('list', 'top')}>
              <G colors={['#FF6B9D', C.card]} style={{ width: 136, height: 86, borderRadius: 18, padding: 12, justifyContent: 'flex-end' }}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>Top Cuba</Text>
              </G>
            </T>
          </ScrollView>
          <Btn onPress={() => A.push('charts')} style={{ marginTop: 18 }}><BT t="Mixes y rankings por género" /></Btn>
          <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginTop: 20, marginBottom: 8, marginLeft: 4 }}>Explorar todo</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {GEN.map(g => (
              <T key={g} onPress={() => setQ(g)} style={{ width: '50%', padding: 5 }} activeOpacity={0.85}>
                <G colors={[GCOL[g] || C.p2, (GCOL[g] || C.p2) + '88']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 96, borderRadius: 18, padding: 14, overflow: 'hidden' }}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{g}</Text>
                  <View style={{ position: 'absolute', right: -6, bottom: -6, transform: [{ rotate: '22deg' }], opacity: 0.55 }}><I name="musical-notes" size={52} color="#fff" /></View>
                </G>
              </T>
            ))}
          </View>
        </>
      ) : (
        <View style={{ marginTop: 12 }}>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            {[['all', 'Todo'], ['songs', 'Canciones'], ['arts', 'Artistas']].map(([id, t]) => <Chip key={id} on={fl === id} t={t} onPress={() => setFl(id)} />)}
          </View>
          {songsR.length === 0 && artsR.length === 0 && <Text style={{ color: C.g, marginTop: 20, textAlign: 'center' }}>Sin resultados para "{q}"</Text>}
          {fl === 'all' && best && (
            <>
              <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginBottom: 8 }}>Mejor resultado</Text>
              <T onPress={() => { save(); best.art ? A.push('artist', best.art) : A.play(songsR, best.song.id, 'Búsqueda'); }} style={[st.card, { flexDirection: 'row', alignItems: 'center' }]}>
                <Cover c={(best.song || A.avail.find(s => s.a === best.art)).c} size={80} r={best.art ? 40 : 10} ic={best.art ? 'person' : 'musical-notes'} />
                <View style={{ marginLeft: 14, flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: C.w, fontSize: 20, fontWeight: '800' }}>{best.art || best.song.t}</Text>
                  <Text style={{ color: C.g }}>{best.art ? 'Artista' : `Canción · ${best.song.a}`}</Text>
                </View>
              </T>
            </>
          )}
          {fl !== 'arts' && songsR.length > 0 && (
            <>
              {fl === 'all' && <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginVertical: 8 }}>Canciones</Text>}
              {songsR.map(s => <Row key={s.id} s={s} on={A.cur?.id === s.id} onPress={() => { save(); A.play(songsR, s.id, 'Búsqueda'); }} />)}
            </>
          )}
          {fl !== 'songs' && artsR.length > 0 && (
            <>
              {fl === 'all' && <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginVertical: 8 }}>Artistas</Text>}
              {artsR.map(a => (
                <T key={a} onPress={() => { save(); A.push('artist', a); }} style={st.row}>
                  <Cover c={A.avail.find(s => s.a === a).c} size={56} r={28} ic="person" />
                  <View style={{ marginLeft: 12 }}><Text style={{ color: C.w, fontWeight: '700', fontSize: 15 }}>{a}</Text><Text style={{ color: C.g, fontSize: 13 }}>Artista</Text></View>
                </T>
              ))}
            </>
          )}
          {!A.offline && ext.length > 0 && (
            <>
              <TierHeader ic="leaf-outline" col="#7CE3A1" t="Música libre" sub="Canciones completas · Jamendo, Free Music Archive y Archive.org" />
              {ext.map(x => <Row key={x.id} s={x} on={A.cur?.id === x.id} onPress={() => A.play(ext, x.id, 'Música libre')} />)}
            </>
          )}
          {!A.offline && dzT.some(x => x.song) && (
            <>
              <TierHeader ic="compass-outline" col="#B467FF" t="Descubrir en Deezer" sub="Vista previa de 30 s · no se descarga · pídela y la traemos" />
              {dzT.filter(x => x.song).map(x => <Row key={x.song.id} s={x.song} on={A.cur?.id === x.song.id} onPress={() => A.play(dzT.filter(y => y.song).map(y => y.song), x.song.id, 'Deezer')} />)}
            </>
          )}
          {!A.offline && (dzA.length > 0 || (songsR.length === 0 && artsR.length === 0 && ext.length === 0 && !dzT.some(x => x.song))) && (
            <>
              <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginTop: 18, marginBottom: 4 }}>¿No lo encuentras?</Text>
              <Text style={{ color: C.g, fontSize: 12, marginBottom: 8 }}>Esto todavía no está en Zunzunify. Pídelo y te avisamos cuando llegue.</Text>
              {dzA.map(x => reqRow('album', x))}
              {dzA.length === 0 && (
                <Btn ghost onPress={() => ask('song', q.trim(), '', null)} style={{ marginTop: 8 }}>
                  <BT ghost t={reqd.includes(`song||${normT(q)}`) ? 'Pedido ✓' : `Pedir "${q.trim()}"`} />
                </Btn>
              )}
            </>
          )}
        </View>
      )}
    </ScrollView>
  );
}

function Library() {
  const A = useContext(Ctx);
  const [f, setF] = useState(null);
  const [sort, setSort] = useState('rec');
  const [grid, setGrid] = useState(false);
  const [adding, setAdding] = useState(false);
  const [nm, setNm] = useState('');
  const likesN = A.likes.length;
  const pls = [...A.playlists].sort((a, b) => (sort === 'az' ? a.n.localeCompare(b.n) : b.id - a.id));
  const arts = [...A.following].sort((a, b) => (sort === 'az' ? a.localeCompare(b) : 0));
  const items = [];
  if (!f || f === 'pl') {
    items.push({ k: 'likes', t: 'Canciones que te gustan', sub: `Playlist · ${likesN} canciones`, c: '#7B5CFF', ic: 'heart', go: () => A.push('list', 'likes') });
    if (A.canDl || A.dl.length) items.push({ k: 'dl', t: 'Descargadas', sub: `Playlist · ${A.dl.length} canciones`, c: '#06D6A0', ic: 'arrow-down', go: () => A.push('list', 'dl') });
    A.saved.forEach(k => { const x = listOf(A, k); if (x.t) items.push({ k: 's' + k, t: x.t, sub: `ZUNZUNIFY · ${x.songs.length} canciones`, c: x.c, ic: x.ic, go: () => A.push('list', k) }); });
    pls.forEach(p => items.push({ k: 'u' + p.id, t: p.n, sub: `Playlist · ${p.ids.length} canciones`, c: C.p2, go: () => A.push('list', 'upl:' + p.id) }));
  }
  if (!f || f === 'art') arts.forEach(a => items.push({ k: 'a' + a, t: a, sub: 'Artista', c: A.songs.find(s => s.a === a)?.c || C.p2, ic: 'person', round: true, go: () => A.push('artist', a) }));
  items.sort((a, b) => (A.pinned.includes(b.k) ? 1 : 0) - (A.pinned.includes(a.k) ? 1 : 0));
  const songsMode = f === 'dl' || f === 'rec';
  const L = listOf(A, f === 'dl' ? 'dl' : 'rec').songs;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingTop: TOP, paddingBottom: 190 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
        <T onPress={() => A.push('profile')}><Avatar size={36} /></T>
        <Text style={{ color: C.w, fontSize: 28, fontWeight: '900', letterSpacing: -0.6, flex: 1, marginLeft: 12 }}>Tu biblioteca</Text>
        {/* Importar música local del almacenamiento del teléfono */}
        <IBtn name="folder-open-outline" onPress={A.importLocalMusic} color={C.p1} />
        <IBtn name={adding ? 'close' : 'add'} onPress={() => setAdding(a => !a)} size={24} />
      </View>
      {adding && (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
          <TextInput value={nm} onChangeText={setNm} placeholder="Nombre de la playlist" placeholderTextColor={C.g} style={[st.input, { flex: 1 }]} />
          <T onPress={() => { A.addPl(nm); setNm(''); setAdding(false); }}>
            <G colors={GR} style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' }}><I name="checkmark" size={26} color={C.bg} /></G>
          </T>
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        {[['pl', 'Playlists'], ['art', 'Artistas'], ['dl', 'Descargadas'], ['rec', 'Recientes']].map(([k, t]) => (
          <Chip key={k} on={f === k} t={t} onPress={() => setF(f === k ? null : k)} />
        ))}
      </View>
      {songsMode ? (
        <>
          {f === 'dl' && !A.canDl && (
            <GView style={st.card}>
              <Text style={{ color: C.w }}>Sube a Oyente para descargar</Text>
              <Btn onPress={A.premium} style={{ marginTop: 10 }}><BT t="Ver planes" /></Btn>
            </GView>
          )}
          {L.length === 0 && <Text style={{ color: C.g, textAlign: 'center', marginTop: 20 }}>Aquí no hay nada todavía.</Text>}
          {L.map(s => <Row key={s.id} s={s} on={A.cur?.id === s.id} onPress={() => A.play(L, s.id, f === 'dl' ? 'Descargadas' : 'Escuchado recientemente')} />)}
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
            <T onPress={() => setSort(s => (s === 'rec' ? 'az' : 'rec'))} style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <I name="swap-vertical" size={18} color={C.w} />
              <Text style={{ color: C.w, fontWeight: '700', marginLeft: 6 }}>{sort === 'rec' ? 'Recientes' : 'Orden alfabético'}</Text>
            </T>
            <T onPress={() => setGrid(g => !g)} style={{ padding: 6 }}><I name={grid ? 'list' : 'grid-outline'} size={22} color={C.w} /></T>
          </View>
          {items.length > 0 && <Text style={{ color: C.g, fontSize: 11, marginBottom: 6 }}>Mantén pulsado un elemento para fijarlo arriba.</Text>}
          {items.length === 0 && <Text style={{ color: C.g, textAlign: 'center', marginTop: 20 }}>Todavía no sigues a nadie. Visita un artista y toca Seguir.</Text>}
          {grid ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {items.map(x => (
                <View key={x.k} style={{ width: '50%', padding: 6 }}>
                  <T onPress={x.go} onLongPress={() => A.togglePin(x.k)} activeOpacity={0.8}>
                    <Cover c={x.c} size={Math.floor((SW - 56) / 2)} r={x.round ? 999 : 10} ic={x.ic} />
                    <Text numberOfLines={1} style={{ color: C.w, fontWeight: '700', marginTop: 6 }}>{x.t}</Text>
                    <Text numberOfLines={1} style={{ color: C.g, fontSize: 12 }}>{x.sub}</Text>
                  </T>
                </View>
              ))}
            </View>
          ) : items.map(x => (
            <T key={x.k} onPress={x.go} onLongPress={() => A.togglePin(x.k)} style={st.row} activeOpacity={0.7}>
              <Cover c={x.c} size={60} r={x.round ? 30 : 8} ic={x.ic} />
              <View style={{ marginLeft: 12, flex: 1 }}>
                <Text numberOfLines={1} style={{ color: C.w, fontWeight: '700', fontSize: 16 }}>{x.t}</Text>
                <Text numberOfLines={1} style={{ color: C.g, fontSize: 13 }}>{A.pinned.includes(x.k) ? '📌 ' : ''}{x.sub}</Text>
              </View>
            </T>
          ))}
        </>
      )}
    </ScrollView>
  );
}

function ListPage({ k }) {
  const A = useContext(Ctx);
  const { t, sub, c, songs, ic } = listOf(A, k);
  const savable = !k.startsWith('upl:') && !['likes', 'rec', 'dl'].includes(k);
  const [flt, setFlt] = useState('');
  const [sortM, setSortM] = useState('orig');
  const [ren, setRen] = useState(false);
  const [nm, setNm] = useState('');
  const mine = k.startsWith('upl:');
  const pid = mine ? Number(k.slice(4)) : null;
  const pl = mine ? A.playlists.find(x => x.id === pid) : null;
  const q = flt.trim().toLowerCase();
  let shown = songs.filter(s => !q || [s.t, s.a].some(x => x.toLowerCase().includes(q)));
  if (sortM === 'title') shown = [...shown].sort((a, b) => a.t.localeCompare(b.t));
  if (sortM === 'artist') shown = [...shown].sort((a, b) => a.a.localeCompare(b.a));
  const total = songs.reduce((n, s) => n + s.d, 0);
  const ids = songs.map(s => s.id);
  const dlAll = songs.length > 0 && songs.every(s => A.dl.includes(s.id));
  const sugg = mine ? A.avail.filter(s => !songs.some(x => x.id === s.id)).slice(0, 6) : [];
  const SORT = { orig: 'Orden original', title: 'Título', artist: 'Artista' };
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 190 }} keyboardShouldPersistTaps="handled">
      <G colors={[c, C.bg]} style={{ paddingTop: TOP + 48, paddingBottom: 14, paddingHorizontal: 18 }}>
        <View style={{ alignItems: 'center', marginBottom: 16 }}>
          <Cover c={c} size={190} r={8} ic={k === 'likes' ? 'heart' : ic || 'musical-notes'} />
        </View>
        {ren ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput value={nm} onChangeText={setNm} autoFocus placeholder="Nombre de la playlist" placeholderTextColor={C.g} style={[st.input, { flex: 1 }]} />
            <T onPress={() => { if (nm.trim()) A.renamePl(pid, nm.trim()); setRen(false); }}>
              <G colors={GR} style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }}><I name="checkmark" size={24} color={C.bg} /></G>
            </T>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ color: C.w, fontSize: 24, fontWeight: '800', flex: 1 }}>{t}</Text>
            {mine && <T onPress={() => { setNm(t); setRen(true); }} style={{ padding: 6 }}><I name="pencil" size={20} color={C.w} /></T>}
          </View>
        )}
        <Text style={{ color: C.g, marginTop: 2 }}>{sub}</Text>
        <Text style={{ color: C.g, marginTop: 4, fontSize: 12 }}>{songs.length} canciones · {durTxt(total)}</Text>
      </G>
      {savable && (
        <T onPress={() => A.toggleSaved(k)} style={[st.pill, { alignSelf: 'flex-start', marginLeft: 18, flexDirection: 'row', alignItems: 'center', borderColor: A.saved.includes(k) ? C.p1 : C.g }]}>
          <I name={A.saved.includes(k) ? 'checkmark-circle' : 'add-circle-outline'} size={20} color={A.saved.includes(k) ? C.p1 : C.w} />
          <Text style={{ color: A.saved.includes(k) ? C.p1 : C.w, fontWeight: '800', marginLeft: 7 }}>{A.saved.includes(k) ? 'En tu biblioteca' : 'Añadir a la biblioteca'}</Text>
        </T>
      )}
      <PlayBar label={t} songs={shown} extra={(
        <>
          <T onPress={() => songs.length && A.dlMany(ids)} style={{ padding: 8 }}>
            <I name={dlAll ? 'arrow-down-circle' : 'arrow-down-circle-outline'} size={28} color={dlAll ? '#7CE3A1' : C.g} />
          </T>
          {mine && <T onPress={() => A.toggleCollab(pid)} style={{ padding: 8 }}><I name={pl && pl.collab ? 'people' : 'people-outline'} size={26} color={pl && pl.collab ? C.p1 : C.g} /></T>}
          {mine && <T onPress={() => A.sharePl(pid)} style={{ padding: 8 }}><I name="share-social-outline" size={26} color={C.g} /></T>}
          {k.startsWith('alb:') && <T onPress={() => A.share({ t, a: 'ZUNZUNIFY' }, LINK + 'album/' + encodeURIComponent(k.slice(4)))} style={{ padding: 8 }}><I name="share-social-outline" size={26} color={C.g} /></T>}
          {mine && <T onPress={() => { A.delPl(pid); A.back(); }} style={{ padding: 8 }}><I name="trash-outline" size={26} color={C.g} /></T>}
        </>
      )} />
      {songs.length > 1 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, marginBottom: 6 }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: '#3B3050', borderRadius: 8, paddingHorizontal: 10, height: 38 }}>
            <I name="search" size={18} color={C.g} />
            <TextInput value={flt} onChangeText={setFlt} placeholder="Buscar en la lista" placeholderTextColor={C.g} style={{ flex: 1, color: C.w, marginLeft: 6 }} />
          </View>
          <T onPress={() => setSortM(m => (m === 'orig' ? 'title' : m === 'title' ? 'artist' : 'orig'))} style={[st.chip, { paddingVertical: 8 }]}>
            <Text style={{ color: C.w, fontSize: 12, fontWeight: '700' }}>{SORT[sortM]}</Text>
          </T>
        </View>
      )}
      {songs.length === 0 && <Text style={{ color: C.g, textAlign: 'center', marginTop: 20, paddingHorizontal: 30 }}>{/^(of|gh|gl|gr):/.test(k) ? 'Esta lista se llena sola. Escucha música, dale ♥ o toca ⋯ en una canción para ponerle estrellas.' : 'Aquí no hay canciones todavía. Toca ⋯ en una canción y elige "Añadir a playlist", o dale ♥.'}</Text>}
      <View style={{ paddingHorizontal: 20 }}>
        {shown.map(s => (
          <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}><Row s={s} on={A.cur?.id === s.id} onPress={() => A.play(shown, s.id, t)} /></View>
            {mine && <T onPress={() => A.rmFromPl(pid, s.id)} style={{ padding: 6 }}><I name="remove-circle-outline" size={22} color={C.g} /></T>}
          </View>
        ))}
      </View>
      {mine && sugg.length > 0 && (
        <>
          <Sh t="Añadir canciones" />
          <View style={{ paddingHorizontal: 20 }}>
            {sugg.map(s => (
              <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}><Row s={s} onPress={() => A.play([s], s.id, 'Sugerencias')} /></View>
                <T onPress={() => A.addToPl(pid, s.id)} style={{ padding: 6 }}><I name="add-circle-outline" size={26} color={C.p1} /></T>
              </View>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function ArtistPage({ p }) {
  const A = useContext(Ctx);
  const aa = (A.adm.artists || []).find(x => x.name === p);
  const info = INFO[p] || (aa ? { f: 0, bio: aa.bio || 'Artista de la música cubana.' } : { f: 50000, bio: 'Artista de la música cubana.' });
  const all = A.songs.filter(s => s.a === p);
  const ql = all.filter(s => A.avail.includes(s));
  const fol = A.following.includes(p);
  const au = INFO[p] ? null : A.users.find(u => u.name === p);
  const fcount = INFO[p] ? INFO[p].f + (fol ? 1 : 0) : au ? (au.followers || 0) : info.f + (fol ? 1 : 0);
  const c = all[0]?.c || C.p2;
  const sim = [...new Set(A.avail.filter(s => s.a !== p && all.some(x => x.g === s.g)).map(s => s.a))].slice(0, 8);
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 190 }}>
      <G colors={[c, C.bg]} style={{ paddingTop: TOP + 50, paddingBottom: 16, alignItems: 'center', paddingHorizontal: 20 }}>
        {!!(au?.cover || aa?.has_cover) && <Image source={{ uri: au?.cover || admMedia(aa.id, 'cover', 'artist') }} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: TOP + 230, opacity: 0.55 }} />}
        <Cover c={c} size={150} r={75} ic="person" />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 12, zIndex: 20 }}>
          <Text style={{ color: C.w, fontSize: 28, fontWeight: '800', textAlign: 'center', flexShrink: 1 }}>{p}</Text>
          {isVer(au) && <View style={{ marginLeft: 8 }}><VerifiedBadge size={28} gold={isGold(au)} /></View>}
        </View>
        <Text style={{ color: C.g, marginTop: 2 }}>{fmtN(fcount)} seguidores</Text>
      </G>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 }}>
        <T onPress={() => A.toggleFollow(p)} style={[st.pill, { borderColor: fol ? C.p1 : C.g }]}>
          <Text style={{ color: fol ? C.p1 : C.w, fontWeight: '700' }}>{fol ? 'Siguiendo' : 'Seguir'}</Text>
        </T>
        <T onPress={() => A.push('list', 'radio:' + p)} style={st.pill}><Text style={{ color: C.w, fontWeight: '700' }}>Radio</Text></T>
        <T onPress={() => A.share({ t: 'Mira a ' + p, a: 'ZUNZUNIFY' }, LINK + 'artist/' + encodeURIComponent(p))} style={{ padding: 6 }}><I name="share-outline" size={24} color={C.w} /></T>
      </View>
      <PlayBar label={p} songs={ql} />
      <Sh t="Populares" />
      <View style={{ paddingHorizontal: 20 }}>
        {ql.map((s, i) => <Row key={s.id} s={s} i={i} on={A.cur?.id === s.id} onPress={() => A.play(ql, s.id, p)} />)}
      </View>
      {(() => {
        const albs = [...new Set(all.map(albumOf))];
        return albs.length > 0 && (
          <>
            <Sh t="Discos" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}>
              {albs.map(n => (
                <Card key={n} c={all.find(x => albumOf(x) === n).c} t={n} sub="Álbum" size={130} onPress={() => A.push('list', 'alb:' + p + '||' + n)} />
              ))}
            </ScrollView>
          </>
        );
      })()}
      {sim.length > 0 && (
        <>
          <Sh t="Los fans también escuchan" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}>
            {sim.map(a => (
              <T key={a} onPress={() => A.push('artist', a)} style={{ width: 96, alignItems: 'center' }}>
                <Cover c={A.songs.find(s => s.a === a).c} size={92} r={46} ic="person" />
                <Text numberOfLines={2} style={{ color: C.w, fontSize: 12, textAlign: 'center', marginTop: 6 }}>{a}</Text>
                <Text style={{ color: C.g, fontSize: 11 }}>Artista</Text>
              </T>
            ))}
          </ScrollView>
        </>
      )}
      <Sh t="Acerca de" />
      <GView style={[st.card, { marginHorizontal: 20 }]}>
        <Text style={{ color: C.g, lineHeight: 22 }}>{info.bio}</Text>
      </GView>
    </ScrollView>
  );
}

const SheetItem = ({ ic, t, onPress, col }) => (
  <T onPress={onPress} activeOpacity={0.7} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9 }}>
    <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' }}>
      <I name={ic} size={21} color={col || C.w} />
    </View>
    <Text style={{ color: col || C.w, fontSize: 16, marginLeft: 14, fontWeight: '700' }}>{t}</Text>
  </T>
);
function Sheet({ show }) {
  const A = useContext(Ctx);
  const s = A.sheet;
  const [mode, setMode] = useState('main');
  useEffect(() => { setMode('main'); }, [s?.id]);
  if (!s || !show) return null;
  const liked = A.likes.includes(s.id);
  const dl = A.dl.includes(s.id);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={A.closeSheet}>
      <T activeOpacity={1} onPress={A.closeSheet} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' }}>
        <T activeOpacity={1} style={st.sheet}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.card }}>
            <Cover img={s.img} c={s.c} size={56} />
            <View style={{ marginLeft: 12, flex: 1 }}>
              <Text numberOfLines={1} style={{ color: C.w, fontWeight: '800', fontSize: 17 }}>{s.t}</Text>
              <Text numberOfLines={1} style={{ color: C.g }}>{s.a}</Text>
            </View>
          </View>
          <ScrollView style={{ maxHeight: 440 }}>
            {mode === 'genre' ? (
              <>
                <SheetItem ic="chevron-back" t="Volver" onPress={() => setMode('main')} />
                {ALL_GEN.map(g => <SheetItem key={g} ic={s.g === g ? 'checkmark-circle' : 'ellipse-outline'} col={s.g === g ? C.p1 : C.w} t={g} onPress={() => { A.updateSong(s.id, { g }); A.closeSheet(); A.toast('Género guardado'); }} />)}
              </>
            ) : mode === 'main' ? (
              <>
                <RateStars id={s.id} />
                {!!s.mine && !s.cloud && <SheetItem ic="pricetag-outline" t="Cambiar género" onPress={() => setMode('genre')} />}
                <SheetItem ic={liked ? 'heart' : 'heart-outline'} col={liked ? C.p1 : C.w} t={liked ? 'Quitar de Canciones que te gustan' : 'Añadir a Canciones que te gustan'} onPress={() => A.toggleLike(s.id)} />
                <SheetItem ic="add-circle-outline" t="Añadir a playlist" onPress={() => setMode('pl')} />
                {!!A.curList && <SheetItem ic="remove-circle-outline" t="Quitar de esta playlist" onPress={() => { A.rmFromPl(Number(A.curList.slice(4)), s.id); A.closeSheet(); }} />}
                <SheetItem ic="list" t="Añadir a la cola" onPress={() => { A.addToQueue(s); A.closeSheet(); }} />
                <SheetItem ic="play-forward" t="Reproducir a continuación" onPress={() => { A.playNext(s); A.closeSheet(); }} />
                {s.dz
                  ? <SheetItem ic="add-circle-outline" t="Pedir canción" onPress={() => { A.askSong('song', s.t, s.a, s.did); A.closeSheet(); }} />
                  : <SheetItem ic={dl ? 'arrow-down-circle' : 'arrow-down-circle-outline'} col={dl ? '#7CE3A1' : C.w} t={dl ? 'Quitar descarga' : 'Descargar'} onPress={() => { A.toggleDl(s.id); A.closeSheet(); }} />}
                <SheetItem ic="person-outline" t="Ir al artista" onPress={() => A.goArtist(s.a)} />
                <SheetItem ic="disc-outline" t="Ir al álbum" onPress={() => { A.closeSheet(); A.setOpen(false); A.push('list', 'alb:' + s.a + '||' + albumOf(s)); }} />
                <SheetItem ic="radio-outline" t="Ir a la radio de la canción" onPress={() => { A.closeSheet(); A.setOpen(false); A.push('list', 'radio:' + s.a); }} />
                <SheetItem ic="share-outline" t="Compartir" onPress={() => { A.share(s); A.closeSheet(); }} />
                <SheetItem ic="eye-off-outline" t="Ocultar esta canción" onPress={() => { A.hide(s.id); A.closeSheet(); }} />
              </>
            ) : (
              <>
                <SheetItem ic="chevron-back" t="Volver" onPress={() => setMode('main')} />
                <SheetItem ic="add" col={C.p1} t="Nueva playlist con esta canción" onPress={() => { A.addPl(s.t, s.id); A.closeSheet(); A.toast('Playlist creada'); }} />
                {A.playlists.map(p => (
                  <SheetItem key={p.id} ic={p.ids.includes(s.id) ? 'checkmark-circle' : 'ellipse-outline'} col={p.ids.includes(s.id) ? C.p1 : C.w} t={p.n} onPress={() => A.addToPl(p.id, s.id)} />
                ))}
              </>
            )}
          </ScrollView>
        </T>
      </T>
    </Modal>
  );
}

// Diseño propio y animación propia para cada plan
const TH = {
  free:    { ic: 'musical-note', sub: 'Empieza a escuchar', ac: '#22E58A', bd: ['#22E58A', '#9B5CFF'], bg: ['#10231B', '#0A1410'], btn: ['#22E58A', '#9B5CFF'], bt: '#06180F' },
  vip:     { ic: 'flash', sub: 'Música sin interrupciones', ac: '#00E5FF', bd: ['#00E5FF', '#8A5CFF'], bg: ['#0C3A44', '#08222B'], btn: ['#00E5FF', '#8A5CFF'], bt: '#04222A' },
  prem:    { ic: 'diamond', sub: 'Hasta 256 kbps y todo offline', ac: '#C9A2FF', bd: ['#FF8AD8', '#8E5BFF'], bg: ['#2B1A4A', '#170E2B'], btn: ['#FF8AD8', '#8E5BFF'], bt: '#fff' },
  ultra:   { ic: 'star', sub: 'La experiencia definitiva', ac: '#E2C26F', bd: ['#F8E7A6', '#B8902F'], bg: ['#17140C', '#0B0A07'], btn: ['#F8E7A6', '#C9A13B'], bt: '#1B1507' },
  fam:     { ic: 'people', sub: 'Para toda la casa', ac: '#5BE3A0', bd: ['#5BE3A0', '#1AA37A'], bg: ['#0C3A32', '#07201D'], btn: ['#5BE3A0', '#1AA37A'], bt: '#052A20' },
  a_pro:   { ic: 'stats-chart', sub: 'Sube y mide tu música', ac: '#6FA8FF', bd: ['#6FA8FF', '#3F5BFF'], bg: ['#0F2450', '#0A1430'], btn: ['#6FA8FF', '#3F5BFF'], bt: '#fff' },
  a_star:  { ic: 'sparkles', sub: 'Llega a la portada de Cuba', ac: '#FFB547', bd: ['#FFE08A', '#FF7A3D'], bg: ['#3A1E0B', '#1D0F06'], btn: ['#FFE08A', '#FF8A3D'], bt: '#2B1204' },
};
const Shimmer = ({ w, h, period = 3600, delay = 0, tint = 'rgba(255,255,255,0.16)' }) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const l = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(period - 1300),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    l.start(); return () => l.stop();
  }, []);
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -20, left: 0, width: 60, height: h + 40, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-80, w + 40] }) }, { rotate: '18deg' }] }}>
      <G colors={['transparent', tint, 'transparent']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
    </Animated.View>
  );
};
const Twinkle = ({ x, y, s, delay, c }) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const l = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 700, useNativeDriver: true }),
      Animated.delay(1800),
    ]));
    l.start(); return () => l.stop();
  }, []);
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: x, top: y, opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }] }}>
      <Spark s={s} c={c} />
    </Animated.View>
  );
};
const Eq = ({ c }) => {
  const bars = useRef([0, 1, 2, 3, 4].map(() => new Animated.Value(0.3))).current;
  useEffect(() => {
    const ls = bars.map((b, i) => Animated.loop(Animated.sequence([
      Animated.timing(b, { toValue: 1, duration: 420 + i * 90, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(b, { toValue: 0.25, duration: 460 + i * 70, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ])));
    ls.forEach(l => l.start()); return () => ls.forEach(l => l.stop());
  }, []);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 22, gap: 3 }}>
      {bars.map((b, i) => <Animated.View key={i} style={{ width: 4, height: 22, borderRadius: 2, backgroundColor: c, transform: [{ translateY: b.interpolate({ inputRange: [0, 1], outputRange: [11, 0] }) }, { scaleY: b }] }} />)}
    </View>
  );
};
const Family = ({ c }) => {
  const d = useRef([0, 1, 2, 3, 4].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const l = Animated.loop(Animated.sequence([
      Animated.stagger(160, d.map(v => Animated.spring(v, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }))),
      Animated.delay(2200),
      Animated.parallel(d.map(v => Animated.timing(v, { toValue: 0, duration: 300, useNativeDriver: true }))),
      Animated.delay(500),
    ]));
    l.start(); return () => l.stop();
  }, []);
  return (
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {d.map((v, i) => <Animated.View key={i} style={{ opacity: v, transform: [{ scale: v }] }}><I name="person-circle" size={20} color={c} /></Animated.View>)}
    </View>
  );
};
// Tarjeta de Artista Estrella: negra, con los verdes y morados del zunzún
const StarBanner = () => {
  const [dim, setDim] = useState({ w: 320, h: 130 });
  const dot = useRef(new Animated.Value(0)).current;
  const fl = useRef(new Animated.Value(0)).current;
  const st5 = useRef([0, 1, 2, 3, 4].map(() => new Animated.Value(0.35))).current;
  useEffect(() => {
    const ls = [
      Animated.loop(Animated.sequence([Animated.timing(dot, { toValue: 1, duration: 900, useNativeDriver: true }), Animated.timing(dot, { toValue: 0, duration: 900, useNativeDriver: true })])),
      Animated.loop(Animated.sequence([Animated.timing(fl, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }), Animated.timing(fl, { toValue: 0, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true })])),
      Animated.loop(Animated.sequence([
        Animated.stagger(180, st5.map(v => Animated.timing(v, { toValue: 1, duration: 320, useNativeDriver: true }))),
        Animated.delay(900),
        Animated.parallel(st5.map(v => Animated.timing(v, { toValue: 0.35, duration: 500, useNativeDriver: true }))),
        Animated.delay(600),
      ])),
    ];
    ls.forEach(l => l.start()); return () => ls.forEach(l => l.stop());
  }, []);
  return (
    <G colors={['#19E27A', '#2A9D8F', '#9B3DFF', '#19E27A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ marginHorizontal: 20, marginBottom: 14, borderRadius: 22, padding: 1.4 }}>
      <View onLayout={e => setDim({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} style={{ borderRadius: 20.6, backgroundColor: '#000', overflow: 'hidden', paddingVertical: 16, paddingHorizontal: 14 }}>
        <G colors={['rgba(155,61,255,0.28)', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', left: -40, top: -40, width: 200, height: 200, borderRadius: 100 }} />
        <G colors={['rgba(25,226,122,0.18)', 'transparent']} start={{ x: 1, y: 1 }} end={{ x: 0, y: 0 }} style={{ position: 'absolute', right: -50, bottom: -60, width: 200, height: 200, borderRadius: 100 }} />
        <Shimmer w={dim.w} h={dim.h} period={4200} tint="rgba(190,140,255,0.2)" />
        <Twinkle x={dim.w - 60} y={12} s={10} delay={0} c="#19E27A" />
        <Twinkle x={dim.w - 32} y={46} s={8} delay={1100} c="#B67BFF" />
        <Twinkle x={dim.w - 96} y={54} s={7} delay={1900} c="#19E27A" />
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Animated.View style={{ transform: [{ translateY: fl.interpolate({ inputRange: [0, 1], outputRange: [3, -4] }) }] }}>
            <ZunzunLogo size={86} />
          </Animated.View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {st5.map((v, i) => <Animated.View key={i} style={{ opacity: v, marginRight: 3, transform: [{ scale: v.interpolate({ inputRange: [0.35, 1], outputRange: [0.85, 1.15] }) }] }}><I name="star" size={11} color={i % 2 ? '#B67BFF' : '#19E27A'} /></Animated.View>)}
            </View>
            <Text style={{ color: C.w, fontSize: 12, fontWeight: '900', letterSpacing: 3, marginTop: 6 }}>ARTISTA ESTRELLA</Text>
            <G colors={['#19E27A', '#9B3DFF', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 1.5, marginVertical: 6, borderRadius: 1 }} />
            <Text style={{ color: C.w, fontSize: 16, fontWeight: '700' }}>Tu música está en portada</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, alignSelf: 'flex-start', borderWidth: 1, borderColor: 'rgba(155,61,255,0.6)', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: 'rgba(155,61,255,0.12)' }}>
              <Animated.View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#19E27A', marginRight: 7, opacity: dot.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }} />
              <Text style={{ color: '#D9C2FF', fontSize: 10, fontWeight: '800', letterSpacing: 1.3 }}>DESTACADO EN INICIO</Text>
            </View>
          </View>
        </View>
      </View>
    </G>
  );
};
const PlanCard = ({ p }) => {
  const A = useContext(Ctx);
  const mine = p.k === 'u' ? A.plan === p.id : A.aplan === p.id;
  const free = p.cup === 0;
  const t = TH[p.id] || TH.vip;
  const feats = p.f.map(f => (typeof f === 'string' ? [f, 1] : f));
  const idx = Math.max(0, PLANS.filter(x => x.k === p.k && (x.cup > 0) === (p.cup > 0)).findIndex(x => x.id === p.id));
  const enter = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const [dim, setDim] = useState({ w: 320, h: 300 });
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 600, delay: 80 + idx * 110, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    // pulso suave del aura (solo planes destacados)
    if (['prem', 'ultra', 'a_star'].includes(p.id)) {
      const l = Animated.loop(Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]));
      l.start(); return () => l.stop();
    }
  }, []);
  const hasTag = !!p.tag || p.id === 'a_pro' || p.id === 'a_star';
  const tag = p.tag || (p.id === 'a_pro' ? 'MÁS POPULAR' : p.id === 'a_star' ? 'PREMIUM' : '');
  return (
    <Animated.View style={{ marginBottom: 18, opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }, { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) }] }}>
      {['prem', 'ultra', 'a_star'].includes(p.id) && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: -2, right: -2, top: -2, bottom: -2, borderRadius: 26, backgroundColor: t.bd[0], opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.04, 0.22] }) }} />
      )}
      <G colors={mine ? [t.ac, t.bd[1]] : t.bd} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 24, padding: free ? 1 : 1.6 }}>
        <G colors={t.bg} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} onLayout={e => setDim({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
          style={{ borderRadius: 22.5, padding: 18, overflow: 'hidden' }}>
          {!free && <Shimmer w={dim.w} h={dim.h} period={p.id === 'ultra' ? 3200 : 4200} delay={idx * 400} tint={p.id === 'ultra' || p.id === 'a_star' ? 'rgba(255,240,190,0.2)' : 'rgba(255,255,255,0.13)'} />}
          {p.id === 'ultra' && <>
            <Twinkle x={dim.w - 70} y={16} s={11} delay={0} c="#F6E2A0" />
            <Twinkle x={dim.w - 40} y={52} s={8} delay={900} c="#DDB556" />
            <Twinkle x={dim.w - 100} y={60} s={7} delay={1700} c="#F6E2A0" />
          </>}
          {p.id === 'a_star' && <>
            <Twinkle x={dim.w - 80} y={20} s={10} delay={300} c="#FFE08A" />
            <Twinkle x={dim.w - 46} y={58} s={8} delay={1200} c="#FFB547" />
          </>}
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <G colors={t.bd} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 54, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center', shadowColor: t.bd[0], shadowOpacity: 0.55, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 8 }}>
              <I name={t.ic} size={27} color={p.id === 'free' ? C.w : t.bt === '#fff' ? '#fff' : t.bt} />
            </G>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ color: C.w, fontSize: 21, fontWeight: '900', letterSpacing: -0.2 }}>{p.n}</Text>
              <Text style={{ color: t.ac, fontSize: 12, fontWeight: '600', marginTop: 2 }}>{t.sub}</Text>
            </View>
            {p.id === 'a_pro' && <Eq c={t.ac} />}
            {mine && <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 }}><I name="checkmark-circle" size={14} color={t.ac} /><Text style={{ color: C.w, fontSize: 11, fontWeight: '800', marginLeft: 4 }}>ACTIVO</Text></View>}
          </View>
          {hasTag && !mine && (
            <G colors={t.bd} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3, marginTop: 12 }}>
              <Text style={{ color: p.id === 'prem' || p.id === 'a_pro' ? '#fff' : t.bt, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 }}>{tag}</Text>
            </G>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 14 }}>
            <Text style={{ color: free ? C.w : t.ac, fontSize: 40, fontWeight: '900', letterSpacing: -1 }}>{free ? 'Gratis' : p.cup}</Text>
            {!free && <Text style={{ color: C.g, fontSize: 14, marginLeft: 6, marginBottom: 6 }}>CUP{p.days ? '' : ' / mes'}</Text>}
          </View>
          {!free && <Text style={{ color: C.g, fontSize: 12 }}>o {p.usdt} USDT{p.days ? '' : ' al mes'}</Text>}
          {!!p.days && (
            <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 }}>
              <I name="time-outline" size={14} color={t.ac} />
              <Text style={{ color: t.ac, fontSize: 12, fontWeight: '800', marginLeft: 5 }}>Duración: {p.days} días</Text>
            </View>
          )}
          {p.id === 'fam' && <View style={{ marginTop: 10 }}><Family c={t.ac} /></View>}
          <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.1)', marginVertical: 14 }} />
          {feats.map(([f, ok]) => (
            <View key={f} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: ok ? t.ac + '2A' : 'rgba(255,255,255,0.06)' }}>
                <I name={ok ? 'checkmark' : 'close'} size={14} color={ok ? t.ac : '#5E7A84'} />
              </View>
              <Text style={{ color: ok ? C.w : C.g, marginLeft: 11, fontSize: 14.5, fontWeight: ok ? '600' : '400', flex: 1 }}>{f}</Text>
            </View>
          ))}
          <T activeOpacity={0.85} disabled={mine} style={{ marginTop: 10, opacity: mine ? 0.55 : 1 }}
            onPress={() => {
              if (mine) return;
              if (free) { A.activate(A.me.id, p.id, true); A.toast('Plan activado'); }
              else A.push('pay', p.id);
            }}>
            {mine
              ? <View style={[st.btn, { backgroundColor: 'rgba(255,255,255,0.08)' }]}><Text style={[st.btnTxt, { color: C.w }]}>Plan actual</Text></View>
              : <G colors={t.btn} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[st.btn, { shadowColor: t.btn[0], shadowOpacity: 0.5, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 }]}><Text style={[st.btnTxt, { color: t.bt }]}>{free ? 'Elegir' : 'Pagar y activar'}</Text></G>}
          </T>
        </G>
      </G>
    </Animated.View>
  );
};

function Plans({ tab }) {
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingTop: tab ? TOP + 6 : 12, paddingBottom: 190 }} showsVerticalScrollIndicator={false}>
      {tab ? (
        <>
          <G colors={[C.pu + 'CC', '#0E3B49', C.bg]} locations={[0, 0.6, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.hero}>
            <PremLogo size={72} on />
            <Text style={{ color: C.w, fontSize: 30, fontWeight: '900', marginTop: 14, letterSpacing: -0.6 }}>Hazte Premium</Text>
            <Text style={{ color: 'rgba(255,255,255,0.8)', textAlign: 'center', marginTop: 6, lineHeight: 20 }}>Elige el plan que va contigo y activa el cian de Zunzunify.</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 }}>
              {[['arrow-down-circle-outline', 'Descargas'], ['cloud-offline-outline', 'Offline'], ['sparkles', 'Canvas'], ['musical-notes', 'Hasta 320 kbps']].map(([ic, tx]) => (
                <View key={tx} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 16, paddingHorizontal: 11, paddingVertical: 6 }}>
                  <I name={ic} size={15} color="#fff" /><Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', marginLeft: 6 }}>{tx}</Text>
                </View>
              ))}
            </View>
          </G>
          <Text style={[st.eyebrow, { marginVertical: 12 }]}>PLANES PARA OYENTES</Text>
          {PLANS.filter(p => p.k === 'u').map(p => <PlanCard key={p.id} p={p} />)}
        </>
      ) : (
        <>
          <Text style={st.eyebrow}>PLANES PARA ARTISTAS</Text>
          <Text style={{ color: C.g, marginTop: 6, marginBottom: 14 }}>Sube tu música y llega a toda Cuba.</Text>
          {PLANS.filter(p => p.k === 'a' && p.cup > 0).map(p => <PlanCard key={p.id} p={p} />)}
        </>
      )}
    </ScrollView>
  );
}

function Pay({ p }) {
  const A = useContext(Ctx);
  const plan = PM[p];
  const [m, setM] = useState(null);
  const [f, setF] = useState({});
  const [img, setImg] = useState(null);
  const [b64, setB64] = useState(null);
  const [order, setOrder] = useState(null);
  const [est, setEst] = useState('pendiente');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const cloud = isCloud(A.me.id);
  const pick = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.4, base64: true });
      if (!r.canceled) { setImg(r.assets[0].uri); setB64(r.assets[0].base64 || null); }
    } catch (e) { A.toast('No se pudo abrir la galería'); }
  };
  const copy = async t => { try { await Clipboard.setStringAsync(t); A.toast('Copiado'); } catch (e) {} };
  const amtNum = o => (o.moneda === 'USDT' ? Number(o.monto).toFixed(4) : Number(o.monto).toFixed(8));
  // Cripto: el servidor crea un pedido con un monto único (así sabe quién pagó). Transfermóvil: se envía el comprobante al Bot 2
  const choose = async x => {
    setM(x);
    if (!x.crypto) return;
    setBusy(true);
    const r = await payCall('pedido', { plan: plan.id, metodo: x.id });
    setBusy(false);
    if (r.ok && r.j && r.j.pedido) setOrder(r.j.pedido);
    else { setM(null); A.toast(r.status === 0 ? NETERR : 'No se pudo crear el pedido. Inténtalo de nuevo'); }
  };
  const back = () => { setM(null); setF({}); setImg(null); setB64(null); setOrder(null); };
  const okTm = !!m && !m.crypto && (f.card || '').trim().length >= 4 && (f.ref || '').trim().length >= 4 && !!b64;
  const send = async () => {
    setBusy(true);
    const r = await payCall('pedido', { plan: plan.id, metodo: 'tm', card: (f.card || '').trim(), amt: Number(f.amt || plan.cup), ref: (f.ref || '').trim(), proof: b64 });
    setBusy(false);
    if (r.ok && r.j && r.j.pedido) { setOrder({ ...r.j.pedido, tm: true }); A.syncPlan && A.syncPlan(); }
    else A.toast(r.status === 0 ? NETERR : 'No se pudo enviar el comprobante. Inténtalo de nuevo');
  };
  // Espera la confirmación del servidor (se revisa cada 10 segundos mientras esta pantalla está abierta)
  useEffect(() => {
    if (!order || est !== 'pendiente') return;
    let alive = true;
    const check = async () => {
      const r = await sbCall('/rest/v1/pagos?id=eq.' + order.id + '&select=estado,activado');
      const row = r.ok && Array.isArray(r.j) ? r.j[0] : null;
      if (!alive || !row || row.estado === 'pendiente') return;
      if (row.estado === 'pagado' && !row.activado) return;
      setEst(row.estado);
      if (row.estado === 'pagado') A.syncPlan && A.syncPlan();
    };
    const t = setInterval(check, 10000);
    return () => { alive = false; clearInterval(t); };
  }, [order && order.id, est]);
  const isCrypto = !!(m && m.crypto);
  const steps = isCrypto ? ['Plan', 'Método', 'Pago', 'Activado'] : ['Plan', 'Método', 'Instrucciones', 'Comprobante', 'Pendiente'];
  const stepIdx = isCrypto ? (order ? 2 : 1) : (m ? 3 : 1);
  const until = order && order.vence ? new Date(order.vence).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) : '';
  const box = { padding: 24, alignItems: 'center', marginTop: 40 };
  const ttl = { color: C.w, fontSize: 22, fontWeight: '800', marginTop: 12 };
  const msg = { color: C.g, textAlign: 'center', marginVertical: 12 };

  if (!cloud) {
    return (
      <View style={box}>
        <I name="lock-closed" size={54} color={C.p1} />
        <Text style={ttl}>Inicia sesión con tu cuenta Zunzunify</Text>
        <Text style={msg}>Para pagar, entra con tu cuenta Zunzunify o con Google.</Text>
        <Btn onPress={() => A.back()} style={{ alignSelf: 'stretch' }}><BT t="Volver" /></Btn>
      </View>
    );
  }
  if (est === 'pagado') {
    return (
      <View style={box}>
        <I name="checkmark-circle" size={64} color="#7CE3A1" />
        <Text style={ttl}>Plan activado</Text>
        <Text style={msg}>Pago recibido. Tu plan {plan.n} ya está activo.</Text>
        <Btn onPress={() => A.back()} style={{ alignSelf: 'stretch' }}><BT t="Listo" /></Btn>
      </View>
    );
  }
  if (est === 'rechazado' || est === 'vencido') {
    return (
      <View style={box}>
        <I name="close-circle" size={64} color="#FF7A7A" />
        <Text style={ttl}>{est === 'vencido' ? 'Pedido vencido' : 'Pago rechazado'}</Text>
        <Text style={msg}>{est === 'vencido' ? 'Este pedido ya no está activo. Crea uno nuevo desde Planes.' : 'No pudimos confirmar tu pago. Revisa los datos e inténtalo de nuevo.'}</Text>
        <Btn onPress={() => A.back()} style={{ alignSelf: 'stretch' }}><BT t="Volver" /></Btn>
      </View>
    );
  }
  if (order && order.tm) {
    return (
      <View style={box}>
        <I name="hourglass" size={60} color={C.p1} />
        <Text style={ttl}>Pago PENDIENTE</Text>
        <Text style={msg}>Recibimos tu comprobante. En cuanto se confirme, tu plan {plan.n} se activa solo.</Text>
        <Btn onPress={() => A.back()} style={{ alignSelf: 'stretch' }}><BT t="Listo" /></Btn>
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 170 }} keyboardShouldPersistTaps="handled">
      <View style={{ marginBottom: 14 }}>
        <View style={{ flexDirection: 'row' }}>
          {steps.map((x, i) => <G key={x} colors={i <= stepIdx ? GR : ['rgba(255,255,255,0.12)', 'rgba(255,255,255,0.12)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1, height: 5, borderRadius: 3, marginHorizontal: 2 }} />)}
        </View>
        <Text style={{ color: C.g, fontSize: 12, fontWeight: '700', marginTop: 8 }}>Paso {stepIdx + 1} de {steps.length} · {steps[stepIdx]}</Text>
      </View>
      <GView style={st.card}>
        <Text style={{ color: C.w, fontWeight: '900', fontSize: 24, letterSpacing: -0.4 }}>{plan.n}</Text>
        <Text style={{ color: C.p1 }}>{plan.cup} CUP · {plan.usdt} USDT{plan.days ? ` · ${plan.days} días` : ' / mes'}</Text>
      </GView>
      {!m ? (
        <>
          <H t="Elige cómo pagar" />
          {METHODS.map(x => (
            <T key={x.id} onPress={() => choose(x)} style={[st.card, { flexDirection: 'row', alignItems: 'center' }, x.tag && { borderWidth: 2, borderColor: C.p1 }]}>
              <I name={x.ic} size={26} color={C.p1} />
              <View style={{ marginLeft: 12, flex: 1 }}>
                <Text style={{ color: C.w, fontWeight: '700' }}>{x.n}</Text>
                {x.tag && <Text style={{ color: C.p1, fontSize: 12 }}>★ {x.tag}</Text>}
              </View>
              <I name="chevron-forward" size={20} color={C.g} />
            </T>
          ))}
        </>
      ) : (
        <>
          <T onPress={back}>
            <Text style={{ color: C.p1, marginVertical: 10 }}>← Cambiar método ({m.n})</Text>
          </T>
          {isCrypto ? (
            <>
              <Text style={{ color: C.w, fontWeight: '800', fontSize: 16 }}>Envía el monto exacto a esta billetera</Text>
              {busy || !order ? (
                <GView style={[st.card, { marginTop: 10 }]}><Text style={{ color: C.g }}>Creando tu pedido…</Text></GView>
              ) : (
                <>
                  <GView style={[st.card, { marginTop: 10 }]}>
                    <Text style={{ color: C.g }}>Monto exacto</Text>
                    <T onPress={() => copy(amtNum(order))}>
                      <Text style={{ color: C.p1, fontSize: 30, fontWeight: '900', letterSpacing: -0.8 }}>{amtNum(order)} {order.moneda}  📋</Text>
                    </T>
                    <Text style={{ color: C.g, fontSize: 12, marginTop: 4, lineHeight: 17 }}>Debe llegar exacto, con todos los decimales: así sabemos que eres tú. Si pagas desde un exchange, suma la comisión de retiro.</Text>
                    <Text style={{ color: C.g, marginTop: 8 }}>Red: {m.net}</Text>
                    <T onPress={() => copy(WALLET[m.id])} style={[st.input, { justifyContent: 'center', marginTop: 8 }]}>
                      <Text style={{ color: C.w, fontSize: 12 }} numberOfLines={2}>{WALLET[m.id]}</Text>
                    </T>
                    <Btn ghost onPress={() => copy(WALLET[m.id])} style={{ marginTop: 8 }}>
                      <I name="copy" size={18} color={C.w} />
                      <Text style={{ color: C.w, marginLeft: 8, fontWeight: '700' }}>Copiar dirección</Text>
                    </Btn>
                    <View style={{ alignSelf: 'center', backgroundColor: '#fff', padding: 10, borderRadius: 12, marginTop: 12 }}>
                      <Image source={{ uri: 'https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=0&data=' + encodeURIComponent(WALLET[m.id]) }} style={{ width: 160, height: 160 }} />
                    </View>
                  </GView>
                  <GView style={[st.card, { flexDirection: 'row', alignItems: 'center' }]}>
                    <I name="hourglass" size={26} color={C.p1} />
                    <View style={{ marginLeft: 12, flex: 1 }}>
                      <Text style={{ color: C.w, fontWeight: '700' }}>Esperando tu pago…</Text>
                      <Text style={{ color: C.g, fontSize: 12, lineHeight: 17 }}>Revisamos la billetera cada 5 minutos y tu plan se activa solo. No tienes que enviar capturas.{m.coin !== 'USDT' ? ' Hace falta 1 confirmación de la red.' : ''}{until ? ` Pedido válido hasta las ${until}.` : ''}</Text>
                    </View>
                  </GView>
                </>
              )}
            </>
          ) : (
            <>
              <Text style={{ color: C.w, fontWeight: '800', fontSize: 16 }}>Paga por {m.n.split(' ')[0]} y sube tu comprobante</Text>
              <GView style={[st.card, { marginTop: 10 }]}>
                <Text style={{ color: C.g }}>Tarjeta destino</Text>
                <T onPress={() => copy(CARD[m.id].replace(/ /g, ''))}>
                  <Text style={{ color: C.w, fontSize: 20, fontWeight: '800', letterSpacing: 1 }}>{CARD[m.id]}  📋</Text>
                </T>
                <Text style={{ color: C.g, marginTop: 8 }}>Monto a pagar</Text>
                <Text style={{ color: C.p1, fontSize: 34, fontWeight: '900', letterSpacing: -0.8 }}>{plan.cup} CUP</Text>
              </GView>
              <TextInput value={f.card ?? ''} onChangeText={v => set('card', v)} placeholder="Tu tarjeta (últimos 4 dígitos)" placeholderTextColor={C.g} keyboardType="number-pad" maxLength={4} style={[st.input, { marginBottom: 10 }]} />
              <TextInput value={f.amt ?? String(plan.cup)} onChangeText={v => set('amt', v)} placeholder="Monto en CUP" placeholderTextColor={C.g} keyboardType="number-pad" style={[st.input, { marginBottom: 10 }]} />
              <TextInput value={f.ref ?? ''} onChangeText={v => set('ref', v)} placeholder="Número de comprobante" placeholderTextColor={C.g} style={st.input} />
              <Btn ghost onPress={pick} style={{ marginTop: 10 }}>
                <I name="image" size={18} color={C.w} />
                <Text style={{ color: C.w, marginLeft: 8, fontWeight: '700' }}>{img ? 'Cambiar captura' : 'Subir captura'}</Text>
              </Btn>
              {img && <Image source={{ uri: img }} style={{ height: 140, borderRadius: 12, marginTop: 10 }} resizeMode="cover" />}
              <Btn off={!okTm || busy} onPress={() => okTm && !busy && send()} style={{ marginTop: 14 }}><BT t={busy ? 'Un momento…' : 'Enviar comprobante'} /></Btn>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

// ===== Estudio de Artista (independiente, con su propia navegación) =====
const dkey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
// Serie de reproducciones por día / semana / mes / año a partir del registro diario
const seriesSum = (log, per) => {
  const now = new Date();
  const day = d => log[dkey(d)] || 0;
  if (per === 'day') return Array.from({ length: 14 }, (_, i) => { const d = addDays(now, i - 13); return { l: String(d.getDate()), f: `${d.getDate()} ${MESES[d.getMonth()]}`, v: day(d) }; });
  if (per === 'week') return Array.from({ length: 8 }, (_, i) => { const end = addDays(now, -7 * (7 - i)); let t = 0; for (let k = 0; k < 7; k++) t += day(addDays(end, -k)); const st0 = addDays(end, -6); return { l: `${st0.getDate()}/${st0.getMonth() + 1}`, f: `Semana del ${st0.getDate()} ${MESES[st0.getMonth()]}`, v: t }; });
  if (per === 'month') return Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - (11 - i), 1); const pre = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; const t = Object.keys(log).filter(k => k.startsWith(pre)).reduce((a, k) => a + log[k], 0); return { l: MESES[d.getMonth()], f: `${MESES[d.getMonth()]} ${d.getFullYear()}`, v: t }; });
  return Array.from({ length: 5 }, (_, i) => { const y = now.getFullYear() - (4 - i); const t = Object.keys(log).filter(k => k.startsWith(String(y))).reduce((a, k) => a + log[k], 0); return { l: String(y), f: String(y), v: t }; });
};
// Serie de seguidores (valor acumulado) a partir de las fotos diarias
const seriesLast = (flog, per, cur) => {
  const keys = Object.keys(flog).sort();
  const at = key => { let v = null; for (const k of keys) { if (k <= key) v = flog[k]; } return v == null ? (keys.length ? flog[keys[0]] : cur) : v; };
  const now = new Date();
  if (per === 'day') return Array.from({ length: 14 }, (_, i) => { const d = addDays(now, i - 13); return { l: String(d.getDate()), f: `${d.getDate()} ${MESES[d.getMonth()]}`, v: at(dkey(d)) }; });
  if (per === 'week') return Array.from({ length: 8 }, (_, i) => { const end = addDays(now, -7 * (7 - i)); return { l: `${end.getDate()}/${end.getMonth() + 1}`, f: `Hasta el ${end.getDate()} ${MESES[end.getMonth()]}`, v: at(dkey(end)) }; });
  if (per === 'month') return Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - (11 - i) + 1, 0); const dd = d > now ? now : d; return { l: MESES[d.getMonth()], f: `${MESES[d.getMonth()]} ${d.getFullYear()}`, v: at(dkey(dd)) }; });
  return Array.from({ length: 5 }, (_, i) => { const y = now.getFullYear() - (4 - i); const d = y === now.getFullYear() ? now : new Date(y, 11, 31); return { l: String(y), f: String(y), v: at(dkey(d)) }; });
};
const demoOf = (data, base) => data.map((x, i) => ({ ...x, v: Math.round(base * (0.45 + 0.4 * Math.abs(Math.sin((i + 2) * 1.7)) + (i / data.length) * 0.5)) }));
const BarChart = ({ data, h = 150, unit = '', avg = true }) => {
  const [sel, setSel] = useState(null);
  const max = Math.max(1, ...data.map(x => x.v));
  const k = sel != null && sel < data.length ? sel : data.length - 1;
  const mean = data.reduce((a, x) => a + x.v, 0) / Math.max(1, data.length);
  const my = (mean / max) * (h - 4);
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', marginBottom: 12 }}>
        <Text style={{ color: C.w, fontSize: 30, fontWeight: '900', letterSpacing: -0.8 }}>{data[k].v.toLocaleString('es')}{unit}</Text>
        <Text style={{ color: C.g, fontSize: 12.5, fontWeight: '600', marginLeft: 8 }}>{data[k].f}</Text>
      </View>
      <View style={{ height: h, flexDirection: 'row', alignItems: 'flex-end' }}>
        {[0.25, 0.5, 0.75].map(g => <View key={g} pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: g * h, height: 1, backgroundColor: 'rgba(255,255,255,0.06)' }} />)}
        {data.map((x, i) => (
          <T key={i} activeOpacity={0.8} onPress={() => setSel(i)} style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: data.length > 12 ? 1.5 : 3 }}>
            <G colors={i === k ? [C.gr[0], C.gr[1]] : ['rgba(255,255,255,0.30)', 'rgba(255,255,255,0.10)']} style={{ width: '100%', height: Math.max(5, (x.v / max) * (h - 4)), borderRadius: 7 }} />
          </T>
        ))}
        {avg && mean > 0 && (
          <>
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: my, height: 1, backgroundColor: `rgba(${C.rgb},0.6)` }} />
            <View pointerEvents="none" style={{ position: 'absolute', right: 0, bottom: my + 3 }}>
              <Text style={{ color: C.p1, fontSize: 9.5, fontWeight: '800' }}>{`prom. ${Math.round(mean).toLocaleString('es')}`}</Text>
            </View>
          </>
        )}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 8 }}>
        {data.map((x, i) => <Text key={i} numberOfLines={1} style={{ flex: 1, textAlign: 'center', color: i === k ? C.w : C.g, fontSize: 10, fontWeight: i === k ? '800' : '500' }}>{x.l}</Text>)}
      </View>
    </View>
  );
};
const Kpi = ({ ic, label, value, sub }) => (
  <GView style={[st.card, { width: '48.4%', marginBottom: 10, padding: 14 }]}>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: `rgba(${C.rgb},0.16)` }}><I name={ic} size={17} color={C.p1} /></View>
      <Text numberOfLines={1} style={{ color: C.g, fontWeight: '700', fontSize: 11.5, marginLeft: 8, flex: 1 }}>{label}</Text>
    </View>
    <Text numberOfLines={1} style={{ color: C.w, fontSize: 26, fontWeight: '900', letterSpacing: -0.6, marginTop: 10 }}>{value}</Text>
    {!!sub && <Text style={{ color: C.p1, fontSize: 11.5, fontWeight: '700', marginTop: 2 }}>{sub}</Text>}
  </GView>
);
const StudioCard = ({ title, right, children }) => (
  <GView style={[st.card, { padding: 16 }]}>
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
      <Text style={{ color: C.w, fontSize: 17, fontWeight: '800', flex: 1, letterSpacing: -0.2 }}>{title}</Text>
      {right}
    </View>
    {children}
  </GView>
);
const SBtn = ({ ic, t, onPress, ghost, danger, style }) => (
  <T onPress={onPress} activeOpacity={0.85} style={style}>
    {ghost || danger
      ? <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: danger ? 'rgba(255,90,90,0.12)' : 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: danger ? 'rgba(255,110,110,0.45)' : 'rgba(255,255,255,0.14)' }}>
        {!!ic && <I name={ic} size={17} color={danger ? '#FF8A8A' : C.w} />}<Text style={{ color: danger ? '#FF8A8A' : C.w, fontWeight: '700', fontSize: 13, marginLeft: ic ? 7 : 0 }}>{t}</Text>
      </View>
      : <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 11 }, st.glow]}>
        {!!ic && <I name={ic} size={18} color={C.bg} />}<Text style={{ color: C.bg, fontWeight: '900', fontSize: 14, marginLeft: ic ? 7 : 0 }}>{t}</Text>
      </G>}
  </T>
);
const PER_N = { day: 'día', week: 'semana', month: 'mes', year: 'año' };
const PER_R = { day: 'últimos 14 días', week: 'últimas 8 semanas', month: 'últimos 12 meses', year: 'últimos 5 años' };
// Variación contra el periodo anterior
const Delta = ({ cur, prev }) => {
  if (prev == null) return null;
  const flat = prev === 0 && cur === 0;
  const up = cur >= prev;
  const col = flat ? C.g : up ? '#7CE3A1' : '#FF8A8A';
  const txt = flat ? 'Sin cambios' : prev === 0 ? 'Nuevo' : `${up ? '+' : '−'}${Math.round((Math.abs(cur - prev) / prev) * 100)}%`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: col + '22' }}>
      {!flat && <I name={up ? 'trending-up' : 'trending-down'} size={14} color={col} />}
      <Text style={{ color: col, fontSize: 12, fontWeight: '800', marginLeft: flat ? 0 : 4 }}>{txt}</Text>
    </View>
  );
};
const MiniStat = ({ l, v, s }) => (
  <View style={{ flex: 1 }}>
    <Text style={{ color: C.g, fontSize: 11, fontWeight: '700' }}>{l}</Text>
    <Text numberOfLines={1} style={{ color: C.w, fontSize: 20, fontWeight: '900', marginTop: 2, letterSpacing: -0.3 }}>{v}</Text>
    {!!s && <Text numberOfLines={1} style={{ color: C.g, fontSize: 11, marginTop: 1 }}>{s}</Text>}
  </View>
);
const SPill = ({ ic, t, on, danger, onPress }) => (
  <T onPress={onPress} activeOpacity={0.85} style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 14, paddingHorizontal: 11, paddingVertical: 7, marginRight: 8, marginTop: 8, backgroundColor: danger ? 'rgba(255,90,90,0.12)' : on ? `rgba(${C.rgb},0.18)` : 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: danger ? 'rgba(255,110,110,0.45)' : on ? C.p1 : 'rgba(255,255,255,0.12)' }}>
    <I name={ic} size={15} color={danger ? '#FF8A8A' : on ? C.p1 : C.w} />
    <Text style={{ color: danger ? '#FF8A8A' : on ? C.p1 : C.w, fontSize: 12.5, fontWeight: '700', marginLeft: 6 }}>{t}</Text>
  </T>
);
const StepHead = ({ n, t, sub }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
    <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: C.bg, fontWeight: '900', fontSize: 13 }}>{n}</Text>
    </G>
    <View style={{ marginLeft: 10, flex: 1 }}>
      <Text style={{ color: C.w, fontSize: 16, fontWeight: '800' }}>{t}</Text>
      {!!sub && <Text style={{ color: C.g, fontSize: 12, marginTop: 1 }}>{sub}</Text>}
    </View>
  </View>
);
// Menú inferior propio del estudio: 4 secciones y un botón central grande para subir música
const STUDIO_TABS = [['home', 'Resumen', 'grid-outline', 'grid'], ['aud', 'Audiencia', 'stats-chart-outline', 'stats-chart'], ['music', 'Catálogo', 'musical-notes-outline', 'musical-notes'], ['visual', 'Visual', 'color-palette-outline', 'color-palette']];
const StudioNav = () => {
  const A = useContext(Ctx);
  if (!['a_pro', 'a_star'].includes(A.aplan)) return null;
  const s = A.ssec;
  const tab = ([k, l, off, on]) => {
    const act = s === k;
    return (
      <T key={k} onPress={() => A.setSsec(k)} activeOpacity={0.8} style={{ flex: 1, alignItems: 'center', paddingVertical: 6 }}>
        <View style={{ width: 52, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: act ? `rgba(${C.rgb},0.20)` : 'transparent' }}>
          <I name={act ? on : off} size={22} color={act ? C.p1 : C.g} />
        </View>
        <Text numberOfLines={1} style={{ color: act ? C.p1 : C.g, fontSize: 10.5, fontWeight: act ? '800' : '600', marginTop: 1 }}>{l}</Text>
      </T>
    );
  };
  const up = s === 'upload';
  return (
    <View style={{ marginHorizontal: 14, marginTop: 4, marginBottom: BOT, paddingTop: 24 }}>
      <GView scene style={[st.tabs, { marginHorizontal: 0, marginTop: 0, marginBottom: 0 }]}>
        {tab(STUDIO_TABS[0])}
        {tab(STUDIO_TABS[1])}
        <View style={{ width: 78, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 6 }}>
          <Text numberOfLines={1} style={{ color: up ? C.p1 : C.g, fontSize: 10.5, fontWeight: up ? '800' : '600' }}>Subir</Text>
        </View>
        {tab(STUDIO_TABS[2])}
        {tab(STUDIO_TABS[3])}
      </GView>
      <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' }}>
        <T onPress={() => A.setSsec('upload')} activeOpacity={0.85}>
          <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: C.bg }, st.glow]}>
            <I name={up ? 'cloud-upload' : 'add'} size={30} color={C.bg} />
          </G>
        </T>
      </View>
    </View>
  );
};
function ArtistStudio() {
  const A = useContext(Ctx);
  const me = A.me;
  const pro = ['a_pro', 'a_star'].includes(A.aplan);
  const sec = ['home', 'aud', 'music', 'visual', 'upload'].includes(A.ssec) ? A.ssec : 'home';
  const go = s => A.setSsec(s);
  const [vis, setVis] = useState('cover');
  const [per, setPer] = useState('day');
  const [demo, setDemo] = useState(false);
  const [ti, setTi] = useState(''); const [ge, setGe] = useState(''); const [al, setAl] = useState(''); const [ly, setLy] = useState('');
  const [cvOn, setCvOn] = useState(false);
  const [file, setFile] = useState(null);
  const [coverF, setCoverF] = useState(null);
  const [canvasF, setCanvasF] = useState(null);
  const [step, setStep] = useState(''); // texto de progreso mientras sube
  const busyUp = useRef(false);
  const draft = useRef(null); // permite reintentar sin volver a enviar lo ya subido
  const [lySong, setLySong] = useState(null); const [lyTxt, setLyTxt] = useState('');
  const [delId, setDelId] = useState(null);
  useEffect(() => { if (pro) A.snapFollowers(); }, [pro]);
  const mine = A.songs.filter(s => s.mine && !s.local);
  const plog = A.plog || {};
  const plays = mine.reduce((n, s) => n + (A.pc[s.id] || 0), 0);
  const empty = Object.keys(plog).length === 0;
  const fol = me.followers || 0;
  const top = [...mine].sort((a, b) => (A.pc[b.id] || 0) - (A.pc[a.id] || 0));
  const topMax = Math.max(1, A.pc[top[0]?.id] || 0);
  const days = me.exp ? Math.max(0, Math.ceil((me.exp - Date.now()) / 864e5)) : null;
  const soon = days != null && days <= 7;
  const PER = [['day', 'Días'], ['week', 'Semanas'], ['month', 'Meses'], ['year', 'Años']];
  const pickAudio = async () => {
    if (busyUp.current) return;
    if (!DocumentPicker) return A.toast('El selector de archivos no está disponible en esta versión de la app');
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: ['audio/mpeg', 'audio/mp3'], copyToCacheDirectory: true });
      const f = !r.canceled && r.assets && r.assets[0];
      if (!f) return;
      if (!/\.mp3$/i.test(f.name || '')) return A.toast('Elige un archivo MP3');
      if (f.size > LIMITS.audio) return A.toast('El MP3 no puede pasar de 20 MB');
      setFile({ uri: f.uri, file: f.file, name: f.name, size: f.size, type: 'audio/mpeg' });
      if (!ti.trim()) setTi(f.name.replace(/\.mp3$/i, ''));
    } catch (e) { A.toast('No se pudo abrir el archivo'); }
  };
  const pickSongCover = async () => {
    if (busyUp.current) return;
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
      const f = !r.canceled && r.assets && r.assets[0];
      if (!f) return;
      if (f.fileSize > LIMITS.cover) return A.toast('La foto no puede pasar de 5 MB');
      const type = f.mimeType || 'image/jpeg';
      setCoverF({ uri: f.uri, file: f.file, name: f.fileName || 'portada.jpg', type });
    } catch (e) { A.toast('No se pudo abrir la galería'); }
  };
  const pickCanvas = async () => {
    if (busyUp.current) return;
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 0.7 });
      const f = !r.canceled && r.assets && r.assets[0];
      if (!f) return;
      if (f.duration > (Platform.OS === 'web' ? 30 : 30000)) return A.toast('El Canvas debe durar 30 segundos o menos');
      if (f.fileSize > LIMITS.canvas) return A.toast('El video no puede pasar de 10 MB');
      if (f.mimeType ? f.mimeType !== 'video/mp4' : !/\.mp4$/i.test(f.uri)) return A.toast('El Canvas debe ser un video MP4');
      setCanvasF({ uri: f.uri, file: f.file, name: f.fileName || 'canvas.mp4', type: 'video/mp4' });
    } catch (e) { A.toast('No se pudo abrir la galería'); }
  };
  const pickCover = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [16, 9], quality: 0.6 });
      if (!r.canceled) { A.setCover(r.assets[0].uri); A.toast('Foto de portada actualizada'); }
    } catch (e) { A.toast('No se pudo abrir la galería'); }
  };
  const pickPhoto = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.6 });
      if (!r.canceled) { A.setPhoto(r.assets[0].uri); A.toast('Foto actualizada'); }
    } catch (e) { A.toast('No se pudo abrir la galería'); }
  };
  const up = async () => {
    if (busyUp.current) return;
    if (!pro) return A.toast('Necesitas Artista Pro o Estrella para subir');
    if (!isCloud(me.id)) return A.toast('Para publicar, entra con una cuenta de usuario y contraseña');
    if (!file) return A.toast('Elige tu archivo MP3');
    if (!ti.trim()) return A.toast('Escribe el título');
    busyUp.current = true;
    const stop = msg => { busyUp.current = false; setStep(''); A.toast(msg); };
    const meta = { title: ti.trim(), album: al.trim(), genre: canonG(ge) || 'Otro', lyrics: ly.trim() };
    const sig = JSON.stringify([me.id, meta, file.uri]);
    setStep('Preparando…');
    if (!draft.current || draft.current.sig !== sig) {
      const r = await upCall('?a=start', meta);
      if (!r.ok) return stop(upError(r));
      draft.current = { sig, id: r.j.id, done: {} };
    }
    const d = draft.current;
    for (const [k, f, label] of [['audio', file, 'Subiendo audio'], ['cover', coverF, 'Subiendo portada'], ['canvas', canvasF, 'Subiendo Canvas']]) {
      if (!f || d.done[k] === f.uri) continue;
      setStep(label + '…');
      const r = await upCall(`?a=file&k=${k}&id=${d.id}`, fileForm(f), p => setStep(`${label}… ${Math.round(p * 100)}%`));
      if (!r.ok) return stop(upError(r));
      d.done[k] = f.uri;
    }
    // Si quitó la portada o el Canvas después de subirlos, se empieza de nuevo la próxima vez
    setStep(meta.lyrics ? 'Publicando…' : 'Buscando la letra y publicando…');
    const r = await upCall('?a=publish', { id: d.id });
    if (!r.ok) return stop(upError(r));
    draft.current = null; busyUp.current = false; setStep('');
    A.addCloud(r.j.song);
    setTi(''); setGe(''); setAl(''); setLy(''); setFile(null); setCoverF(null); setCanvasF(null);
    A.toast(r.j.autoLyrics ? '¡Publicada! Encontramos la letra' : '¡Canción publicada!'); go('music');
  };
  const hero = (
    <View>
      <View style={{ height: 210 }}>
        {me.cover
          ? <Image source={{ uri: me.cover }} style={StyleSheet.absoluteFillObject} resizeMode="cover" />
          : <G colors={[C.pu + 'CC', C.p2 + '88', C.skin === 'none' ? C.bg : 'rgba(0,0,0,0.3)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />}
        <G colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)', C.skin === 'none' ? C.bg : 'rgba(0,0,0,0.65)']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFillObject} />
        <View style={{ position: 'absolute', left: 14, right: 14, top: TOP + 4, flexDirection: 'row', alignItems: 'center' }}>
          <IBtn name="arrow-back" onPress={A.back} style={{ marginLeft: 0, backgroundColor: 'rgba(0,0,0,0.38)' }} />
          <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 11, fontWeight: '800', letterSpacing: 2, marginLeft: 12, flex: 1 }}>ESTUDIO DE ARTISTA</Text>
          <IBtn name="open-outline" onPress={() => A.push('artist', me.name)} size={20} style={{ backgroundColor: 'rgba(0,0,0,0.38)' }} />
        </View>
      </View>
      <View style={{ marginTop: -50, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'flex-end' }}>
        <T onPress={pickPhoto} activeOpacity={0.85} style={{ width: 92, height: 92, borderRadius: 46, padding: 3, borderWidth: 2.5, borderColor: C.p1, backgroundColor: C.bg }}>
          {me.photo ? <Image source={{ uri: me.photo }} style={{ flex: 1, borderRadius: 42 }} /> : <Cover c={C.p2} size={80} r={40} ic="person" />}
        </T>
        <View style={{ flex: 1, marginLeft: 14, paddingBottom: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text numberOfLines={1} style={{ color: C.w, fontSize: 26, fontWeight: '900', letterSpacing: -0.6, flexShrink: 1 }}>{me.name}</Text>
            {isVer(me) && <View style={{ marginLeft: 6, width: 20, height: 20 }}><VerifiedBadge size={20} quiet gold={isGold(me)} /></View>}
          </View>
          <Text style={{ color: C.g, marginTop: 2, fontWeight: '600' }}>{fmtN(fol)} seguidores</Text>
        </View>
      </View>
      {pro && (
        <T onPress={() => A.push('plans')} activeOpacity={0.85} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', marginTop: 12, marginHorizontal: 18, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: soon ? 'rgba(255,170,90,0.14)' : `rgba(${C.rgb},0.14)`, borderWidth: 1, borderColor: soon ? 'rgba(255,170,90,0.5)' : `rgba(${C.rgb},0.4)` }}>
          <I name="ribbon-outline" size={15} color={soon ? '#FFB36B' : C.p1} />
          <Text style={{ color: soon ? '#FFB36B' : C.p1, fontSize: 12.5, fontWeight: '800', marginLeft: 6 }}>{`${PM[A.aplan].n}${days != null ? ` · ${days === 1 ? '1 día restante' : `${days} días restantes`}` : ''}`}</Text>
        </T>
      )}
    </View>
  );
  if (!pro) {
    return (
      <ScrollView contentContainerStyle={{ paddingBottom: 190 }} showsVerticalScrollIndicator={false}>
        {hero}
        <View style={{ padding: 20 }}>
          <GView style={[st.card, { alignItems: 'center', paddingVertical: 24 }]}>
            <I name="mic-off-outline" size={36} color={C.p1} />
            <Text style={{ color: C.w, fontSize: 20, fontWeight: '800', marginTop: 10 }}>Estás en el plan Gratis</Text>
            <Text style={{ color: C.g, textAlign: 'center', marginTop: 6, lineHeight: 20 }}>Con este plan no puedes subir canciones. Compra un plan de artista para empezar a subir tu música.</Text>
          </GView>
          <Text style={[st.eyebrow, { marginTop: 8, marginBottom: 12 }]}>PLANES PARA ARTISTAS</Text>
          {PLANS.filter(p => p.k === 'a' && p.cup > 0).map(p => <PlanCard key={p.id} p={p} />)}
        </View>
      </ScrollView>
    );
  }
  const periodTabs = <Tabs v={per} set={setPer} items={PER} />;
  const demoBtn = (
    <T onPress={() => setDemo(d => !d)} style={{ flexDirection: 'row', alignItems: 'center' }}>
      <I name={demo ? 'eye-outline' : 'eye-off-outline'} size={16} color={C.g} />
      <Text style={{ color: C.g, fontSize: 11.5, fontWeight: '700', marginLeft: 5 }}>{demo ? 'Datos de ejemplo' : 'Ver ejemplo'}</Text>
    </T>
  );
  const playsData = (() => { const d = seriesSum(plog, per); return demo ? demoOf(d, per === 'year' ? 5200 : per === 'month' ? 1400 : per === 'week' ? 320 : 60) : d; })();
  const playsTotal = playsData.reduce((a, x) => a + x.v, 0);
  const pN = playsData.length;
  const playsBest = playsData.reduce((a, x) => (x.v > a.v ? x : a), playsData[0]);
  const folData = (() => { const d = seriesLast(A.flog || {}, per, fol); return demo ? demoOf(d, Math.max(300, fol)).map((x, i, a) => ({ ...x, v: Math.round(Math.max(300, fol) * (0.6 + 0.4 * (i / (a.length - 1)))) })) : d; })();
  const folGain = folData[folData.length - 1].v - folData[0].v;
  const lyN = mine.filter(x => x.lyrics).length;
  const steps = [
    [!!me.photo, 'person-circle-outline', 'Foto de perfil', 'Ponle cara a tu música', pickPhoto],
    [!!me.cover, 'image-outline', 'Foto de portada', 'Se ve detrás de tu nombre', () => { setVis('cover'); go('visual'); }],
    [mine.length > 0, 'cloud-upload-outline', 'Tu primera canción', 'Sube un archivo de audio', () => go('upload')],
    [mine.length > 0 && lyN === mine.length, 'document-text-outline', 'Letras en todas tus canciones', mine.length ? `${lyN} de ${mine.length} con letra` : 'Primero sube una canción', () => { setVis('lyrics'); go('visual'); }],
    [mine.some(x => x.cv), 'film-outline', 'Canvas en una canción', 'Un visual en bucle mientras suena', () => { setVis('canvas'); go('visual'); }],
  ];
  const done = steps.filter(x => x[0]).length;
  const topList = n => (top.length === 0
    ? <Text style={{ color: C.g }}>Aún no has subido música.</Text>
    : top.slice(0, n).map((sg, i) => (
      <View key={sg.id} style={{ marginBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ color: C.p1, width: 22, fontWeight: '900' }}>{i + 1}</Text>
          <Text numberOfLines={1} style={{ color: C.w, fontWeight: '700', flex: 1 }}>{sg.t}</Text>
          <Text style={{ color: C.g, fontWeight: '700' }}>{(A.pc[sg.id] || 0).toLocaleString('es')}</Text>
        </View>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: 6, marginLeft: 22 }}>
          <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 6, borderRadius: 3, width: `${Math.max(4, ((A.pc[sg.id] || 0) / topMax) * 100)}%` }} />
        </View>
      </View>
    )));
  const QA = [
    ['cloud-upload-outline', 'Subir música', () => go('upload'), true],
    ['image-outline', 'Portada', () => { setVis('cover'); go('visual'); }],
    ['film-outline', 'Canvas', () => { setVis('canvas'); go('visual'); }],
    ['document-text-outline', 'Letras', () => { setVis('lyrics'); go('visual'); }],
  ];
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 215 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {hero}
      <View style={{ paddingHorizontal: 16, paddingTop: 18 }}>
        {sec === 'home' && (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18 }}>
              {QA.map(([ic, t, f, main]) => (
                <T key={t} onPress={f} activeOpacity={0.85} style={{ width: '23.5%', alignItems: 'center' }}>
                  {main
                    ? <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ width: 60, height: 60, borderRadius: 21, alignItems: 'center', justifyContent: 'center' }, st.glow]}><I name={ic} size={26} color={C.bg} /></G>
                    : <View style={{ width: 60, height: 60, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}><I name={ic} size={26} color={C.p1} /></View>}
                  <Text numberOfLines={1} style={{ color: C.w, fontSize: 11.5, fontWeight: '700', marginTop: 7 }}>{t}</Text>
                </T>
              ))}
            </View>
            {periodTabs}
            <StudioCard title="Oyentes" right={<Delta cur={playsData[pN - 1].v} prev={playsData[pN - 2] ? playsData[pN - 2].v : null} />}>
              <BarChart data={playsData} />
              <Text style={{ color: C.g, fontSize: 12, marginTop: 12 }}>{demo ? 'Mostrando datos de ejemplo para que veas cómo luce el panel.' : empty ? 'Aún no hay reproducciones. Cuando suenen tus canciones, aquí verás cuántos oyentes tienes por día, semana, mes y año.' : `Total (${PER_R[per]}): ${playsTotal.toLocaleString('es')} reproducciones`}</Text>
              <View style={{ alignItems: 'flex-end', marginTop: 10 }}>{demoBtn}</View>
            </StudioCard>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <Kpi ic="people" label="Seguidores" value={fmtN(fol)} sub={folGain > 0 ? `+${folGain} en el periodo` : null} />
              <Kpi ic="headset-outline" label="Reproducciones" value={plays.toLocaleString('es')} sub="en total" />
              <Kpi ic="musical-notes" label="Canciones" value={String(mine.length)} sub={mine.length ? `${lyN} con letra` : null} />
              <Kpi ic="trending-up" label="Ganancias estimadas" value={`$${(plays * 0.004).toFixed(2)}`} sub="USD" />
            </View>
            {done < steps.length && (
              <StudioCard title="Completa tu perfil" right={<Text style={{ color: C.p1, fontWeight: '900' }}>{`${done}/${steps.length}`}</Text>}>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', marginBottom: 14 }}>
                  <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 6, borderRadius: 3, width: `${Math.max(4, (done / steps.length) * 100)}%` }} />
                </View>
                {steps.map(([ok, ic, t, s, f]) => (
                  <T key={t} onPress={ok ? undefined : f} activeOpacity={ok ? 1 : 0.8} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9 }}>
                    <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: ok ? `rgba(${C.rgb},0.2)` : 'rgba(255,255,255,0.07)' }}>
                      <I name={ok ? 'checkmark' : ic} size={18} color={ok ? C.p1 : C.g} />
                    </View>
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={{ color: ok ? C.g : C.w, fontWeight: '800', fontSize: 14, textDecorationLine: ok ? 'line-through' : 'none' }}>{t}</Text>
                      <Text numberOfLines={1} style={{ color: C.g, fontSize: 12, marginTop: 1 }}>{s}</Text>
                    </View>
                    {!ok && <I name="chevron-forward" size={18} color={C.g} />}
                  </T>
                ))}
              </StudioCard>
            )}
            <StudioCard title="Tus canciones top">{topList(5)}</StudioCard>
          </>
        )}
        {sec === 'aud' && (
          <>
            {periodTabs}
            <StudioCard title="Seguidores" right={<Text style={{ color: C.p1, fontWeight: '900' }}>{fmtN(fol)}</Text>}>
              <BarChart data={folData} avg={false} />
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
                <Delta cur={folData[folData.length - 1].v} prev={folData[0].v} />
                <Text style={{ color: C.g, fontSize: 12, marginLeft: 10, flex: 1 }}>{demo ? 'Datos de ejemplo.' : folGain > 0 ? `Ganaste ${folGain} seguidores (${PER_R[per]}).` : 'El historial de seguidores se guarda cada día que abres el estudio.'}</Text>
              </View>
            </StudioCard>
            <StudioCard title="Oyentes" right={demoBtn}>
              <BarChart data={playsData} />
              <View style={{ flexDirection: 'row', marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' }}>
                <MiniStat l="Total" v={playsTotal.toLocaleString('es')} s={PER_R[per]} />
                <MiniStat l={`Promedio por ${PER_N[per]}`} v={Math.round(playsTotal / pN).toLocaleString('es')} />
                <MiniStat l={`Mejor ${PER_N[per]}`} v={playsBest.v.toLocaleString('es')} s={playsBest.f} />
              </View>
              <View style={{ marginTop: 12 }}><Delta cur={playsData[pN - 1].v} prev={playsData[pN - 2] ? playsData[pN - 2].v : null} /></View>
            </StudioCard>
            <StudioCard title="Oyentes por canción">{topList(8)}</StudioCard>
            <StudioCard title="Ganancias estimadas">
              <Text style={{ color: C.p1, fontSize: 38, fontWeight: '900', letterSpacing: -1 }}>{`$${(plays * 0.004).toFixed(2)}`}<Text style={{ color: C.g, fontSize: 14, fontWeight: '700' }}> USD</Text></Text>
              <Text style={{ color: C.g, fontSize: 12.5, lineHeight: 18, marginTop: 6 }}>Cálculo de referencia: unos 0,004 USD por reproducción. Las reproducciones cuentan cuando se escuchan tus canciones en esta app.</Text>
            </StudioCard>
          </>
        )}
        {sec === 'music' && (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
              <Text style={{ color: C.w, fontSize: 22, fontWeight: '900', letterSpacing: -0.4, flex: 1 }}>{`Mis canciones (${mine.length})`}</Text>
              <SBtn ic="add" t="Subir" onPress={() => go('upload')} />
            </View>
            {mine.length === 0 && (
              <GView style={[st.card, { alignItems: 'center', paddingVertical: 26 }]}>
                <I name="musical-notes-outline" size={36} color={C.p1} />
                <Text style={{ color: C.w, fontSize: 17, fontWeight: '800', marginTop: 10 }}>Aún no has subido música.</Text>
                <Text style={{ color: C.g, textAlign: 'center', marginTop: 6, marginBottom: 16, lineHeight: 19 }}>Sube tu primera canción y aquí podrás ponerle letra, Canvas y ver cuánto suena.</Text>
                <SBtn ic="cloud-upload-outline" t="Subir canción" onPress={() => go('upload')} />
              </GView>
            )}
            {mine.map(sg => (
              <GView key={sg.id} style={[st.card, { padding: 14 }]}>
                <T onPress={() => A.play(mine, sg.id, 'Estudio')} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Cover img={sg.img} c={sg.c} size={56} r={14} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text numberOfLines={1} style={{ color: A.cur?.id === sg.id ? C.p1 : C.w, fontWeight: '800', fontSize: 15.5 }}>{sg.t}</Text>
                    <Text numberOfLines={1} style={{ color: C.g, fontSize: 12, marginTop: 2 }}>{sg.g}{sg.al ? ` · ${sg.al}` : ''}</Text>
                    <Text style={{ color: C.p1, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{`${(A.pc[sg.id] || 0).toLocaleString('es')} reproducciones`}</Text>
                  </View>
                  <I name={A.cur?.id === sg.id && A.playing ? 'pause-circle' : 'play-circle'} size={38} color={C.p1} />
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  <SPill ic="document-text-outline" t={sg.lyrics ? 'Editar letra' : 'Añadir letra'} on={!!sg.lyrics} onPress={() => { setLySong(sg.id); setLyTxt(sg.lyr || ''); setVis('lyrics'); go('visual'); }} />
                  <SPill ic="film-outline" t={sg.cv ? 'Canvas activo' : 'Canvas'} on={!!sg.cv} onPress={() => A.updateSong(sg.id, { cv: !sg.cv })} />
                  {delId === sg.id
                    ? <SPill danger ic="trash-outline" t="Confirmar" onPress={async () => { setDelId(null); if (await A.removeSong(sg.id)) A.toast('Canción eliminada'); }} />
                    : <SPill danger ic="trash-outline" t="Eliminar" onPress={() => setDelId(sg.id)} />}
                </View>
              </GView>
            ))}
          </>
        )}
        {sec === 'upload' && (
          <>
            <Text style={{ color: C.w, fontSize: 24, fontWeight: '900', letterSpacing: -0.5 }}>Subir música</Text>
            <Text style={{ color: C.g, fontSize: 13.5, lineHeight: 19, marginTop: 4, marginBottom: 16 }}>Elige tu MP3, ponle nombre y publica. La portada, el Canvas y la letra son opcionales.</Text>
            <GView style={[st.card, { padding: 16 }]}>
              <StepHead n={1} t="Archivo de audio" />
              <T onPress={pickAudio} activeOpacity={0.85} style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 18, padding: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: file ? C.p1 : 'rgba(255,255,255,0.25)', backgroundColor: file ? `rgba(${C.rgb},0.10)` : 'rgba(255,255,255,0.04)' }}>
                <I name={file ? 'checkmark-circle' : 'cloud-upload-outline'} size={30} color={file ? C.p1 : C.w} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text numberOfLines={1} style={{ color: C.w, fontWeight: '800' }}>{file ? file.name : 'Elegir archivo de audio'}</Text>
                  <Text style={{ color: C.g, fontSize: 12, marginTop: 2 }}>{file ? `${file.size ? (file.size / MB).toFixed(1) + ' MB · ' : ''}Toca para cambiarlo` : 'MP3 a 320 kbps · máximo 20 MB'}</Text>
                </View>
              </T>
            </GView>
            <GView style={[st.card, { padding: 16 }]}>
              <StepHead n={2} t="Datos de la canción" />
              <TextInput value={ti} onChangeText={setTi} placeholder="Título de la canción" placeholderTextColor={C.g} style={[st.input, { marginBottom: 12 }]} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {ALL_GEN.map(g => <View key={g} style={{ marginRight: 8 }}><Chip on={ge === g} t={g} onPress={() => setGe(ge === g ? '' : g)} /></View>)}
              </ScrollView>
              <TextInput value={ge} onChangeText={setGe} placeholder="Género (Salsa, Son, Timba...)" placeholderTextColor={C.g} style={[st.input, { marginBottom: 12 }]} />
              <TextInput value={al} onChangeText={setAl} placeholder="Álbum (opcional)" placeholderTextColor={C.g} style={st.input} />
            </GView>
            <GView style={[st.card, { padding: 16 }]}>
              <StepHead n={3} t="Extras (opcional)" />
              {[['image-outline', 'Foto de portada', 'JPG o PNG, cuadrada', coverF, pickSongCover, setCoverF], ['film-outline', 'Canvas', 'Video MP4 corto: hasta 30 s y 10 MB', canvasF, pickCanvas, setCanvasF]].map(([ic, t, sub, f, pick, set]) => (
                <View key={t} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
                  <T onPress={pick} activeOpacity={0.85} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                    {f && f.type.startsWith('image/')
                      ? <Image source={{ uri: f.uri }} style={{ width: 46, height: 46, borderRadius: 12 }} />
                      : <View style={{ width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `rgba(${C.rgb},0.16)` }}><I name={f ? 'checkmark-circle' : ic} size={22} color={C.p1} /></View>}
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={{ color: C.w, fontWeight: '800' }}>{t}</Text>
                      <Text numberOfLines={1} style={{ color: C.g, fontSize: 12, marginTop: 1 }}>{f ? f.name : sub}</Text>
                    </View>
                  </T>
                  {!!f && <T onPress={() => { if (busyUp.current) return; draft.current = null; set(null); }} style={{ padding: 8 }}><I name="close-circle" size={22} color={C.g} /></T>}
                </View>
              ))}
              <TextInput value={ly} onChangeText={setLy} multiline placeholder={'Letra (opcional). Si la dejas vacía, la buscamos solos.\nSincronizada: [00:12.50] verso...\nO texto simple, una línea por verso'} placeholderTextColor={C.g} style={[st.input, { height: 130, paddingTop: 12, textAlignVertical: 'top' }]} />
            </GView>
            <Text style={{ color: C.g, fontSize: 12, marginBottom: 10 }}>Sube solo música tuya o con permiso para publicarla.</Text>
            <SBtn ic="cloud-upload-outline" t={step || 'Subir canción'} onPress={up} />
          </>
        )}
        {sec === 'visual' && (
          <>
            <Tabs v={vis} set={setVis} items={[['cover', 'Portada'], ['canvas', 'Canvas'], ['lyrics', 'Letras']]} />
            {vis === 'cover' && (
              <>
                <StudioCard title="Foto de portada">
                  <View style={{ height: 160, borderRadius: 20, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' }}>
                    {me.cover ? <Image source={{ uri: me.cover }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : <View style={{ alignItems: 'center' }}><I name="image-outline" size={34} color={C.g} /><Text style={{ color: C.g, marginTop: 6 }}>Aún no tienes foto de portada</Text></View>}
                  </View>
                  <Text style={{ color: C.g, fontSize: 12.5, lineHeight: 18, marginTop: 10 }}>Se muestra detrás de tu nombre en tu página de artista y en este estudio. Mejor en formato horizontal (16:9).</Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                    <SBtn ic="image-outline" t={me.cover ? 'Cambiar portada' : 'Subir portada'} onPress={pickCover} />
                    {!!me.cover && <SBtn ghost ic="trash-outline" t="Quitar" onPress={() => A.setCover(null)} />}
                  </View>
                </StudioCard>
                <StudioCard title="Foto de perfil">
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ width: 72, height: 72, borderRadius: 36, padding: 2, borderWidth: 2, borderColor: C.p1 }}>
                      {me.photo ? <Image source={{ uri: me.photo }} style={{ flex: 1, borderRadius: 34 }} /> : <Cover c={C.p2} size={64} r={32} ic="person" />}
                    </View>
                    <View style={{ flex: 1, marginLeft: 14 }}><SBtn ghost ic="camera-outline" t="Cambiar foto" onPress={pickPhoto} /></View>
                  </View>
                </StudioCard>
              </>
            )}
            {vis === 'canvas' && (
              <StudioCard title="Canvas">
                <Text style={{ color: C.g, fontSize: 13, lineHeight: 19, marginBottom: 12 }}>El Canvas es un visual en bucle que reemplaza la portada cuando suena la canción. Actívalo en las canciones que quieras.</Text>
                {mine.length === 0 && <Text style={{ color: C.g }}>Sube una canción para activar su Canvas.</Text>}
                {mine.map(sg => (
                  <View key={sg.id} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                    <Cover img={sg.img} c={sg.c} size={44} r={10} />
                    <Text numberOfLines={1} style={{ color: C.w, fontWeight: '700', flex: 1, marginLeft: 12 }}>{sg.t}</Text>
                    <SSw v={!!sg.cv} set={v => A.updateSong(sg.id, { cv: v })} />
                  </View>
                ))}
                {mine.some(x => x.cv) && <View style={{ alignItems: 'center', marginTop: 6 }}><CanvasView c={mine.find(x => x.cv).c} size={150} /></View>}
              </StudioCard>
            )}
            {vis === 'lyrics' && (
              <StudioCard title="Letras">
                {mine.length === 0 && <Text style={{ color: C.g }}>Sube una canción para añadirle la letra.</Text>}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                  {mine.map(sg => <View key={sg.id} style={{ marginRight: 8 }}><Chip on={lySong === sg.id} t={sg.t} onPress={() => { setLySong(sg.id); setLyTxt(sg.lyr || ''); }} /></View>)}
                </ScrollView>
                {lySong != null && mine.some(x => x.id === lySong) && (
                  <>
                    <TextInput value={lyTxt} onChangeText={setLyTxt} multiline placeholder={'Escribe o pega la letra.\nSincronizada: [00:12.50] verso...\nO texto simple, una línea por verso'} placeholderTextColor={C.g} style={[st.input, { height: 190, paddingTop: 12, textAlignVertical: 'top' }]} />
                    <Text style={{ color: C.g, fontSize: 12, marginTop: 8 }}>Solo sube letras si tienes los derechos.</Text>
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                      <SBtn ic="checkmark" t="Guardar letra" onPress={async () => { const sg = mine.find(x => x.id === lySong); if (await A.updateSong(lySong, { lyr: lyTxt, lyrics: parseLyrics(lyTxt, sg.d || 200) || undefined })) A.toast('Letra guardada'); }} />
                      {!!lyTxt && <SBtn ghost ic="trash-outline" t="Borrar" onPress={() => { setLyTxt(''); A.updateSong(lySong, { lyr: undefined, lyrics: undefined }); }} />}
                    </View>
                  </>
                )}
              </StudioCard>
            )}
          </>
        )}
      </View>
    </ScrollView>
  );
}

// Catálogo del admin: crear, editar y borrar artistas, álbumes y canciones. Todo pasa por la función "admin-musica";
// el Bot 1 guarda cada archivo en el canal Almacén y el álbum queda publicado en el perfil del artista.
function AdminCatalog() {
  const A = useContext(Ctx);
  const [d, setD] = useState({ artists: [], albums: [], songs: [] });
  const [sel, setSel] = useState(null); // artista abierto
  const [fm, setFm] = useState(null); // formulario abierto: artist | album | song
  const [dl, setDl] = useState(null); // borrado pendiente de confirmar
  const [cf, setCf] = useState('');
  const [step, setStep] = useState('');
  const busy = useRef(false);
  const draft = useRef(null); // permite reintentar un álbum sin volver a enviar lo ya subido
  const call = async (q, body, onPct) => { const r = await admCall(q, body, onPct); if (!r.ok) { A.toast(upError(r)); return null; } return r.j || {}; };
  const reload = async () => {
    const j = await call('?a=list_all', {});
    if (j) { setD({ artists: j.artists || [], albums: j.albums || [], songs: j.songs || [] }); A.loadAdm(); }
  };
  useEffect(() => { reload(); }, []);
  const pickImg = async aspect => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect, quality: 0.8 });
      const f = !r.canceled && r.assets && r.assets[0];
      if (!f) return null;
      if (f.fileSize > LIMITS.cover) { A.toast('La foto no puede pasar de 5 MB'); return null; }
      return { uri: f.uri, file: f.file, name: f.fileName || 'portada.jpg', type: f.mimeType || 'image/jpeg' };
    } catch (e) { A.toast('No se pudo abrir la galería'); return null; }
  };
  const pickMp3 = async () => {
    if (!DocumentPicker) { A.toast('El selector de archivos no está disponible en esta versión de la app'); return []; }
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: ['audio/mpeg', 'audio/mp3'], multiple: true, copyToCacheDirectory: true });
      if (r.canceled || !r.assets) return [];
      const out = [];
      r.assets.forEach((f, i) => {
        if (!/\.mp3$/i.test(f.name || '')) { A.toast('Solo MP3: ' + f.name); return; }
        if (f.size > LIMITS.audio) { A.toast(f.name + ' pasa de 20 MB'); return; }
        const ti = trackInfo(f.name, i);
        out.push({ uri: f.uri, file: f.file, name: f.name, size: f.size, type: 'audio/mpeg', n: ti.n, t: ti.t, ok: ti.n < 1000 });
      });
      return out.sort((a, b) => a.n - b.n);
    } catch (e) { A.toast('No se pudo abrir el archivo'); return []; }
  };
  const stop = m => { busy.current = false; setStep(''); if (m) A.toast(m); };
  const sendTracks = async (albumId, tracks, genre, done) => {
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      if (done && done[t.uri]) continue;
      const lbl = `Subiendo ${i + 1} de ${tracks.length}: ${t.t}`;
      setStep(lbl + '…');
      const q = `?a=song_file&album=${albumId}&track=${t.n}&title=${encodeURIComponent(t.t)}&genre=${encodeURIComponent(genre || '')}`;
      const j = await call(q, fileForm(t), p => setStep(`${lbl}… ${Math.round(p * 100)}%`));
      if (!j) return false;
      if (done) done[t.uri] = true;
    }
    return true;
  };
  const saveArtist = async () => {
    if (busy.current) return;
    const f = fm; const name = (f.name || '').trim();
    if (!name) return A.toast('Escribe el nombre del artista');
    busy.current = true; setStep('Guardando…');
    const j = await call('?a=artist_save', { id: f.id, name, bio: (f.bio || '').trim() });
    if (!j) return stop();
    if (f.cover) {
      setStep('Subiendo foto…');
      const r = await call(`?a=artist_cover&id=${j.artist.id}`, fileForm(f.cover));
      if (!r) { setFm({ ...f, id: j.artist.id }); stop(); return reload(); }
    }
    stop(); setFm(null); A.toast(f.id ? 'Artista actualizado' : 'Artista creado'); reload();
  };
  const saveAlbum = async () => {
    if (busy.current) return;
    const f = fm; const title = (f.title || '').trim();
    if (!title) return A.toast('Escribe el título del álbum');
    if (!f.id && !f.tracks.length) return A.toast('Elige los MP3 del álbum');
    busy.current = true;
    const sig = JSON.stringify([f.id, f.artist_id, title, f.cover && f.cover.uri, f.tracks.map(t => t.uri)]);
    if (!draft.current || draft.current.sig !== sig) draft.current = { sig, id: f.id || null, cover: false, done: {} };
    const dr = draft.current;
    setStep('Guardando álbum…');
    const j = await call('?a=album_save', { id: dr.id, artist_id: f.artist_id, title, year: parseInt(f.year, 10) || null, genre: (f.genre || '').trim() });
    if (!j) return stop();
    dr.id = j.album.id;
    if (f.cover && !dr.cover) {
      setStep('Subiendo portada…');
      const r = await call(`?a=album_cover&id=${dr.id}`, fileForm(f.cover));
      if (!r) return stop();
      dr.cover = true;
    }
    if (f.tracks.length && !(await sendTracks(dr.id, f.tracks, canonG(f.genre) || (f.genre || '').trim(), dr.done))) return stop();
    setStep('Publicando…');
    const pb = await call('?a=album_publish', { id: dr.id });
    if (!pb) return stop();
    draft.current = null; stop(); setFm(null);
    A.toast(f.id ? 'Álbum actualizado' : '¡Álbum publicado en el perfil del artista!'); reload();
  };
  const saveSongs = async () => {
    if (busy.current) return;
    const f = fm;
    if (!f.tracks.length) return A.toast('Elige uno o más MP3');
    const al = d.albums.find(x => x.id === f.album_id) || {};
    let next = Math.max(0, ...d.songs.filter(x => x.album_id === f.album_id).map(x => x.track)) + 1;
    const tracks = f.tracks.map(t => (t.ok ? t : { ...t, n: next++ }));
    busy.current = true;
    if (!(await sendTracks(f.album_id, tracks, al.genre, null))) return stop();
    stop(); setFm(null); A.toast(tracks.length > 1 ? 'Canciones agregadas' : 'Canción agregada'); reload();
  };
  const doDelete = async () => {
    const x = dl;
    if (busy.current) return;
    if ((x.k === 'artist' || x.k === 'album') && cf.trim() !== 'SI BORRAR') return A.toast('Escribe SI BORRAR para confirmar');
    busy.current = true; setStep('Borrando…');
    const j = await call(`?a=${x.k}_delete`, { id: x.id, confirm: cf.trim() });
    if (!j) return stop();
    stop(); setDl(null); setCf('');
    if (x.k === 'artist' && sel === x.id) setSel(null);
    A.toast('Borrado'); reload();
  };
  const mini = (t, onPress, danger) => (
    <T key={t} onPress={onPress} style={[st.chip, { paddingVertical: 6, paddingHorizontal: 12, borderWidth: 1, borderColor: danger ? '#FF7A7A' : C.p1 }]}>
      <Text style={{ color: danger ? '#FF7A7A' : C.p1, fontSize: 12, fontWeight: '800' }}>{t}</Text>
    </T>
  );
  const askDel = (k, id, name) => { setCf(''); setDl({ k, id, name }); };

  // ---- Formularios ----
  if (fm && fm.k === 'artist') return (
    <View style={st.card}>
      <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginBottom: 12 }}>{fm.id ? 'Editar artista' : 'Crear artista'}</Text>
      <TextInput value={fm.name} onChangeText={v => setFm(x => ({ ...x, name: v }))} placeholder="Nombre del artista" placeholderTextColor={C.g} style={[st.input, { marginBottom: 10 }]} />
      <TextInput value={fm.bio} onChangeText={v => setFm(x => ({ ...x, bio: v }))} multiline placeholder="Biografía (opcional)" placeholderTextColor={C.g} style={[st.input, { marginBottom: 10, minHeight: 90, textAlignVertical: 'top' }]} />
      <Btn ghost onPress={async () => { const c = await pickImg([1, 1]); if (c) setFm(x => ({ ...x, cover: c })); }} style={{ marginBottom: 10 }}><BT ghost t={fm.cover ? 'Foto elegida ✓ (cambiar)' : 'Elegir foto del artista'} /></Btn>
      {!!step && <Text style={{ color: C.p1, marginBottom: 8 }}>{step}</Text>}
      <Btn onPress={saveArtist} off={!!step} style={{ marginBottom: 8 }}><BT t="Guardar" /></Btn>
      <Btn ghost onPress={() => !step && setFm(null)}><BT ghost t="Cancelar" /></Btn>
    </View>
  );
  if (fm && fm.k === 'album') return (
    <View style={st.card}>
      <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginBottom: 4 }}>{fm.id ? 'Editar álbum' : 'Crear álbum'}</Text>
      <Text style={{ color: C.g, fontSize: 12, marginBottom: 12 }}>Artista: {(d.artists.find(a => a.id === fm.artist_id) || {}).name}</Text>
      <TextInput value={fm.title} onChangeText={v => setFm(x => ({ ...x, title: v }))} placeholder="Título del álbum" placeholderTextColor={C.g} style={[st.input, { marginBottom: 10 }]} />
      <TextInput value={fm.year} onChangeText={v => setFm(x => ({ ...x, year: v }))} keyboardType="number-pad" maxLength={4} placeholder="Año (opcional)" placeholderTextColor={C.g} style={[st.input, { marginBottom: 10 }]} />
      <TextInput value={fm.genre} onChangeText={v => setFm(x => ({ ...x, genre: v }))} placeholder="Género (Salsa, Son, Timba...)" placeholderTextColor={C.g} style={[st.input, { marginBottom: 10 }]} />
      <Btn ghost onPress={async () => { const c = await pickImg([1, 1]); if (c) setFm(x => ({ ...x, cover: c })); }} style={{ marginBottom: 10 }}><BT ghost t={fm.cover ? 'Portada elegida ✓ (cambiar)' : 'Elegir portada'} /></Btn>
      <Btn ghost onPress={async () => { const t = await pickMp3(); if (t.length) setFm(x => ({ ...x, tracks: t })); }} style={{ marginBottom: 6 }}><BT ghost t={fm.tracks.length ? `${fm.tracks.length} MP3 elegidos (cambiar)` : fm.id ? 'Agregar MP3 (01 - Título)' : 'Elegir MP3 (01 - Título)'} /></Btn>
      {fm.tracks.map(t => (
        <Text key={t.uri} style={{ color: t.ok ? C.g : '#FFB36B', fontSize: 12, marginBottom: 2 }}>{t.ok ? `${t.n}. ${t.t}` : `${t.t} · nombre sin formato "01 - Título"`}</Text>
      ))}
      {!!step && <Text style={{ color: C.p1, marginVertical: 8 }}>{step}</Text>}
      <Btn onPress={saveAlbum} off={!!step} style={{ marginTop: 10, marginBottom: 8 }}><BT t="Publicar" /></Btn>
      <Btn ghost onPress={() => !step && setFm(null)}><BT ghost t="Cancelar" /></Btn>
    </View>
  );
  if (fm && fm.k === 'song') return (
    <View style={st.card}>
      <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginBottom: 4 }}>Agregar canción</Text>
      <Text style={{ color: C.g, fontSize: 12, marginBottom: 12 }}>Álbum: {(d.albums.find(a => a.id === fm.album_id) || {}).title}</Text>
      <Btn ghost onPress={async () => { const t = await pickMp3(); if (t.length) setFm(x => ({ ...x, tracks: t })); }} style={{ marginBottom: 6 }}><BT ghost t={fm.tracks.length ? `${fm.tracks.length} MP3 elegidos (cambiar)` : 'Elegir MP3'} /></Btn>
      {fm.tracks.map(t => <Text key={t.uri} style={{ color: C.g, fontSize: 12, marginBottom: 2 }}>{t.ok ? `${t.n}. ${t.t}` : t.t}</Text>)}
      {!!step && <Text style={{ color: C.p1, marginVertical: 8 }}>{step}</Text>}
      <Btn onPress={saveSongs} off={!!step} style={{ marginTop: 10, marginBottom: 8 }}><BT t="Agregar" /></Btn>
      <Btn ghost onPress={() => !step && setFm(null)}><BT ghost t="Cancelar" /></Btn>
    </View>
  );

  // ---- Listas ----
  const art = d.artists.find(x => x.id === sel);
  const albs = art ? d.albums.filter(x => x.artist_id === art.id) : [];
  return (
    <View>
      {!!step && <Text style={{ color: C.p1, marginBottom: 10 }}>{step}</Text>}
      {!art ? (
        <>
          <Btn onPress={() => setFm({ k: 'artist', name: '', bio: '', cover: null })} style={{ marginBottom: 14 }}><BT t="＋ Crear artista" /></Btn>
          {d.artists.length === 0 && <Text style={{ color: C.g }}>Aún no hay artistas.</Text>}
          {d.artists.map(a => (
            <View key={a.id} style={st.card}>
              <T onPress={() => setSel(a.id)} activeOpacity={0.8}>
                <Text style={{ color: C.w, fontWeight: '800', fontSize: 16 }}>{a.name}</Text>
                <Text style={{ color: C.g, fontSize: 12, marginTop: 2 }}>{d.albums.filter(x => x.artist_id === a.id).length} álbumes · {d.songs.filter(x => x.artist_id === a.id).length} canciones</Text>
              </T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {mini('Abrir', () => setSel(a.id))}
                {mini('Editar', () => setFm({ k: 'artist', id: a.id, name: a.name, bio: a.bio || '', cover: null }))}
                {mini('Borrar', () => askDel('artist', a.id, a.name), true)}
              </View>
            </View>
          ))}
        </>
      ) : (
        <>
          <T onPress={() => setSel(null)} style={{ marginBottom: 10 }}><Text style={{ color: C.p1, fontWeight: '800' }}>← Artistas</Text></T>
          <Text style={{ color: C.w, fontWeight: '800', fontSize: 22 }}>{art.name}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 10 }}>
            {mini('Editar artista', () => setFm({ k: 'artist', id: art.id, name: art.name, bio: art.bio || '', cover: null }))}
            {mini('Borrar artista', () => askDel('artist', art.id, art.name), true)}
          </View>
          <Btn onPress={() => setFm({ k: 'album', artist_id: art.id, title: '', year: '', genre: '', cover: null, tracks: [] })} style={{ marginBottom: 14 }}><BT t="＋ Crear álbum" /></Btn>
          {albs.length === 0 && <Text style={{ color: C.g }}>Este artista no tiene álbumes todavía.</Text>}
          {albs.map(al => (
            <View key={al.id} style={st.card}>
              <Text style={{ color: C.w, fontWeight: '800', fontSize: 16 }}>{al.title}{al.year ? ` · ${al.year}` : ''}</Text>
              {!al.published && <Text style={{ color: '#FFB36B', fontSize: 11, fontWeight: '800', marginTop: 2 }}>BORRADOR · sin publicar</Text>}
              {d.songs.filter(x => x.album_id === al.id).sort((a, b) => a.track - b.track).map(sg => (
                <View key={sg.id} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
                  <Text numberOfLines={1} style={{ color: C.g, flex: 1 }}>{String(sg.track).padStart(2, '0')} - {sg.title}</Text>
                  {mini('Borrar', () => askDel('song', sg.id, sg.title), true)}
                </View>
              ))}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
                {mini('＋ Canción', () => setFm({ k: 'song', album_id: al.id, tracks: [] }))}
                {mini('Editar', () => setFm({ k: 'album', id: al.id, artist_id: al.artist_id, title: al.title, year: al.year ? String(al.year) : '', genre: al.genre || '', cover: null, tracks: [] }))}
                {mini('Borrar', () => askDel('album', al.id, al.title), true)}
              </View>
            </View>
          ))}
        </>
      )}
      <Modal visible={!!dl} transparent animationType="fade" onRequestClose={() => setDl(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 }}>
          <View style={[st.card, { backgroundColor: C.bg }]}>
            <Text style={{ color: C.w, fontWeight: '800', fontSize: 18 }}>{dl && dl.k === 'song' ? '¿Borrar esta canción?' : dl && dl.k === 'album' ? '¿Borrar este álbum?' : '¿Borrar este artista?'}</Text>
            <Text style={{ color: C.g, marginTop: 6, lineHeight: 20 }}>{dl ? dl.name : ''}{dl && dl.k === 'artist' ? '\nSe borran también todos sus álbumes y canciones.' : dl && dl.k === 'album' ? '\nSe borran también todas las canciones del álbum.' : ''}</Text>
            {dl && dl.k !== 'song' && (
              <>
                <Text style={{ color: C.g, marginTop: 12, marginBottom: 6 }}>Para confirmar, escribe SI BORRAR</Text>
                <TextInput value={cf} onChangeText={setCf} autoCapitalize="characters" autoCorrect={false} placeholder="SI BORRAR" placeholderTextColor={C.g} style={st.input} />
              </>
            )}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <Btn ghost onPress={() => { if (!busy.current) { setDl(null); setCf(''); } }} style={{ flex: 1 }}><BT ghost t="Cancelar" /></Btn>
              <Btn onPress={doDelete} off={dl && dl.k !== 'song' && cf.trim() !== 'SI BORRAR'} style={{ flex: 1 }}><BT t="Borrar" /></Btn>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Admin() {
  const A = useContext(Ctx);
  // Solo entra quien el servidor reconoce como admin (ADMIN_USER_ID)
  if (!A.admin) return <Text style={{ color: C.g, padding: 20 }}>No tienes acceso a esta sección.</Text>;
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 170 }} keyboardShouldPersistTaps="handled">
      <AdminCatalog />
    </ScrollView>
  );
}

function Profile() {
  const A = useContext(Ctx);
  const { me, plan } = A;
  const [ed, setEd] = useState(false);
  const [nm, setNm] = useState(me.name);
  const bref = useRef(null);
  const meas = () => { try { bref.current && bref.current.measureInWindow((x, y, w, h) => { if (w) A.badgeTarget.current = { x, y, w, h }; }); } catch (e) {} };
  useEffect(() => { if (!A.celOn) return; const a = setTimeout(meas, 400), b = setTimeout(meas, 2600); return () => { clearTimeout(a); clearTimeout(b); }; }, [A.celOn]);
  const s = stats(A);
  const unread = newsOf(A).some(x => !A.seen.includes(x.id));
  const pickPhoto = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.5 });
      if (!r.canceled) { A.setPhoto(r.assets[0].uri); A.toast('Foto actualizada'); }
    } catch (e) { A.toast('No se pudo abrir la galería'); }
  };
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 190 }} keyboardShouldPersistTaps="handled">
      <G colors={[C.pu + 'AA', C.p2 + '55', C.bg]} locations={[0, 0.55, 1]} style={{ paddingTop: TOP + 10, paddingBottom: 18, alignItems: 'center', paddingHorizontal: 20 }}>
        <T onPress={pickPhoto} activeOpacity={0.85} style={plan === 'ultra' ? { padding: 3, borderRadius: 64, borderWidth: 1.5, borderColor: '#D8B24E' } : { padding: 3, borderRadius: 64, borderWidth: 2, borderColor: C.p1, shadowColor: C.p1, shadowOpacity: 0.55, shadowRadius: 18, shadowOffset: { width: 0, height: 4 }, elevation: 8 }}>
          <Avatar size={110} />
          <View style={{ position: 'absolute', right: 0, bottom: 0, width: 34, height: 34, borderRadius: 17, backgroundColor: C.p1, borderWidth: 3, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' }}>
            <I name="camera" size={16} color={C.bg} />
          </View>
        </T>
        {ed ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
            <TextInput value={nm} onChangeText={setNm} autoFocus placeholder="Tu nombre" placeholderTextColor={C.g} style={[st.input, { width: 200 }]} />
            <T onPress={() => { if (nm.trim()) A.renameMe(nm.trim()); setEd(false); }}>
              <G colors={GR} style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }}><I name="checkmark" size={24} color={C.bg} /></G>
            </T>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 12, zIndex: 20 }}>
            <Text style={{ color: C.w, fontSize: 28, fontWeight: '900', letterSpacing: -0.6, flexShrink: 1 }}>{me.name}</Text>
            {isVer(me) && (
              <View ref={bref} collapsable={false} onLayout={() => A.celOn && setTimeout(meas, 60)} style={{ marginLeft: 8, width: 26, height: 26 }}>
                {!A.celOn && <VerifiedBadge size={26} quiet={A.quiet.current} gold={isGold(me)} />}
              </View>
            )}
          </View>
        )}
        {plan === 'ultra' && <View style={{ marginTop: 12 }}><UltraBadge big /></View>}
        <Text style={{ color: C.g, marginTop: 4 }}>{A.playlists.length} playlists · siguiendo a {A.following.length}</Text>
        <Text style={{ color: C.p1, fontWeight: '700', marginTop: 4 }}>Plan {PM[plan].n}{['a_pro', 'a_star'].includes(me.aplan) ? ` · ${PM[me.aplan].n}` : ''}{me.exp ? ` · vence ${new Date(me.exp).toLocaleDateString('es')}` : ''}</Text>
        {['a_pro', 'a_star'].includes(me.aplan) && (
          <Text style={{ color: C.g, marginTop: 4, textAlign: 'center', paddingHorizontal: 20 }}>
            {(me.followers || 0).toLocaleString('es')} seguidores como artista{(me.followers || 0) >= 50000 ? ' · insignia dorada' : isVer(me) ? ` · verificado · te faltan ${(50000 - (me.followers || 0)).toLocaleString('es')} para la insignia dorada` : ` · te faltan ${Math.max(0, 10000 - (me.followers || 0)).toLocaleString('es')} para la insignia de verificado`}</Text>
        )}
        {!ed && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <T onPress={() => { setNm(me.name); setEd(true); }} style={st.pill}><Text style={{ color: C.w, fontWeight: '700' }}>Editar nombre</Text></T>
            <T onPress={pickPhoto} style={st.pill}><Text style={{ color: C.w, fontWeight: '700' }}>Cambiar foto</Text></T>
          </View>
        )}
      </G>

      {s.arts.length > 0 && (
        <>
          <Sh t="Artistas más escuchados" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}>
            {s.arts.slice(0, 6).map(([a, n]) => (
              <T key={a} onPress={() => A.push('artist', a)} style={{ width: 96, alignItems: 'center' }}>
                <Cover c={A.songs.find(x => x.a === a)?.c || C.p2} size={92} r={46} ic="person" />
                <Text numberOfLines={2} style={{ color: C.w, fontSize: 12, textAlign: 'center', marginTop: 6 }}>{a}</Text>
                <Text style={{ color: C.g, fontSize: 11 }}>{n} reproducciones</Text>
              </T>
            ))}
          </ScrollView>
        </>
      )}

      <T onPress={() => A.push('wrapped')} activeOpacity={0.85} style={{ marginHorizontal: 20, marginTop: 24 }}>
        <G colors={['#0E3B49', '#08202A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.resumen}>
          <View style={st.resIc}><I name="stats-chart" size={20} color={C.bg} /></View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={{ color: C.w, fontSize: 16, fontWeight: '800', letterSpacing: 0.3 }}>Tu resumen ZUNZUNIFY</Text>
            <Text style={{ color: C.g, fontSize: 12, marginTop: 2 }}>Tus artistas, canciones y géneros favoritos</Text>
          </View>
          <I name="chevron-forward" size={20} color={C.p1} />
        </G>
      </T>

      <View style={{ paddingHorizontal: 20, marginTop: 10 }}>
        <SRow ic="diamond-outline" t="Mis planes" sub={plan === 'free' ? 'Plan Gratis' : `Plan ${PM[plan].n}${me.exp ? ' · te quedan ' + Math.max(0, Math.ceil((me.exp - Date.now()) / 864e5)) + ' días' : ''}`} onPress={() => A.push('myplan')} />
        <SRow ic="notifications-outline" t="Novedades" onPress={() => A.push('news')} right={unread ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.p1 }} /> : undefined} />
        <SRow ic="time-outline" t="Historial de reproducción" onPress={() => A.push('history')} />
        {A.admin && <SRow ic="shield-checkmark-outline" t="Panel Admin" onPress={() => A.push('admin')} />}
        <SRow ic="settings-outline" t="Ajustes y privacidad" onPress={() => A.push('settings')} />
      </View>
    </ScrollView>
  );
}

// Mis planes (diamante en el perfil): plan de oyente activo, tiempo restante, precio pagado y planes adquiridos
function MyPlan() {
  const A = useContext(Ctx);
  const [more, setMore] = useState(false);
  const me = A.me;
  const plan = A.plan;
  const p = PM[plan];
  const paid = plan !== 'free';
  const left = me.exp ? Math.max(0, Math.ceil((me.exp - Date.now()) / 864e5)) : 0;
  const fmt = x => (x.cur === 'CUP' ? `${x.amount} CUP` : x.cur === 'USDT' ? `${x.amount} USDT` : `${x.amount} USD en ${x.cur}`);
  const got = A.pays.filter(x => x.uid === me.id && x.st === 'aprobado' && PM[x.plan] && PM[x.plan].k === 'u').reverse();
  const last = got.find(x => x.plan === plan);
  const price = last ? fmt(last) : `${p.cup} CUP · ${p.usdt} USDT`;
  const pct = p.days && me.exp ? Math.min(100, (left / p.days) * 100) : 100;
  const Line = ({ k, v }) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7 }}>
      <Text style={{ color: C.g, fontSize: 14 }}>{k}</Text>
      <Text style={{ color: C.w, fontSize: 14, fontWeight: '800' }}>{v}</Text>
    </View>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 190 }} showsVerticalScrollIndicator={false}>
      <G colors={['#0E3B49', '#08202A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[st.hero, { alignItems: 'stretch' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <G colors={GR} style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }}><I name="diamond" size={24} color={C.bg} /></G>
          <View style={{ marginLeft: 12, flex: 1 }}>
            <Text style={{ color: C.g, fontSize: 12, fontWeight: '700', letterSpacing: 1 }}>{paid ? 'PLAN ACTIVO' : 'TU PLAN'}</Text>
            <Text style={{ color: C.w, fontSize: 24, fontWeight: '800' }}>{paid ? p.n : 'Gratis'}</Text>
          </View>
        </View>
        {paid ? (
          <View style={{ marginTop: 14 }}>
            {me.exp ? (
              <>
                <Line k="Tiempo restante" v={`${left} día${left === 1 ? '' : 's'}`} />
                <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', marginVertical: 6 }}>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: C.p1, width: `${pct}%` }} />
                </View>
                <Line k="Vence el" v={new Date(me.exp).toLocaleDateString('es')} />
              </>
            ) : <Line k="Duración" v="Sin vencimiento" />}
            <Line k="Precio del plan" v={price} />
          </View>
        ) : (
          <>
            <Text style={{ color: C.g, marginTop: 12, lineHeight: 20 }}>Estás en el plan Gratis. Elige un plan de oyente para tener descargas, modo offline y la mejor calidad de sonido.</Text>
            <Btn onPress={A.premium} style={{ marginTop: 14 }}><BT t="Ver planes" /></Btn>
          </>
        )}
      </G>

      {got.length > 0 && (
        <>
          <Text style={[st.eyebrow, { marginTop: 22, marginBottom: 10 }]}>PLANES ADQUIRIDOS</Text>
          {got.map(x => (
            <View key={x.id} style={[st.card, { flexDirection: 'row', alignItems: 'center' }]}>
              <I name="diamond-outline" size={22} color={C.p1} />
              <View style={{ marginLeft: 12, flex: 1 }}>
                <Text style={{ color: C.w, fontWeight: '800', fontSize: 15 }}>{PM[x.plan].n}</Text>
                <Text style={{ color: C.g, fontSize: 12, marginTop: 2 }}>{fmt(x)} · {x.date}</Text>
              </View>
              {x === last && paid && <View style={[st.badge, { marginBottom: 0 }]}><Text style={{ color: C.bg, fontSize: 10, fontWeight: '800', letterSpacing: 1 }}>ACTIVO</Text></View>}
            </View>
          ))}
        </>
      )}

      {paid && (
        <>
          <Btn ghost onPress={() => setMore(v => !v)} style={{ marginTop: 14 }}><BT ghost t={more ? 'Ocultar planes' : 'Renovar o cambiar de plan'} /></Btn>
          {more && (
            <View style={{ marginTop: 14 }}>
              {PLANS.filter(x => x.k === 'u' && x.cup > 0).map(x => <PlanCard key={x.id} p={x} />)}
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

function News() {
  const A = useContext(Ctx);
  const items = newsOf(A);
  useEffect(() => { A.markSeen(items.map(x => x.id)); }, []);
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 170 }}>
      {items.map(x => (
        <T key={x.id} activeOpacity={x.go ? 0.8 : 1} onPress={() => (x.go === 'plans' ? A.premium() : x.go === 'weekly' ? A.push('list', 'weekly') : null)} style={[st.card, { flexDirection: 'row', alignItems: 'center' }]}>
          <I name={x.ic} size={28} color={C.p1} />
          <View style={{ marginLeft: 14, flex: 1 }}>
            <Text style={{ color: C.w, fontWeight: '700', fontSize: 15 }}>{x.t}</Text>
            <Text style={{ color: C.g, fontSize: 12, marginTop: 2 }}>{x.sub}</Text>
          </View>
        </T>
      ))}
    </ScrollView>
  );
}

function History() {
  const A = useContext(Ctx);
  const L = listOf(A, 'rec').songs;
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 170 }}>
      {L.length > 0 && <T onPress={A.clearRecents} style={{ alignSelf: 'flex-end', marginBottom: 6 }}><Text style={{ color: C.p1, fontWeight: '700' }}>Borrar historial</Text></T>}
      {L.length === 0 && <Text style={{ color: C.g, textAlign: 'center', marginTop: 30 }}>Aún no has reproducido nada.</Text>}
      {L.map(s => <Row key={s.id} s={s} on={A.cur?.id === s.id} onPress={() => A.play(L, s.id, 'Historial')} />)}
    </ScrollView>
  );
}

function Wrapped() {
  const A = useContext(Ctx);
  const s = stats(A);
  if (!s.songs.length) {
    return (
      <View style={{ padding: 30, alignItems: 'center', marginTop: 40 }}>
        <I name="sparkles" size={52} color={C.p1} />
        <Text style={{ color: C.w, fontSize: 20, fontWeight: '800', marginTop: 12, textAlign: 'center' }}>Todavía no hay resumen</Text>
        <Text style={{ color: C.g, textAlign: 'center', marginTop: 6 }}>Escucha algunas canciones y aquí verás tus favoritos.</Text>
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 190 }} showsVerticalScrollIndicator={false}>
      <G colors={['#0E4A5C', '#08202A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.wrap}>
        <Text style={st.wrapL}>MINUTOS ESCUCHADOS</Text>
        <Text style={[st.wrapB, { fontSize: 56, color: C.p1 }]}>{s.min}</Text>
        <Text style={{ color: C.g, fontSize: 12 }}>Tiempo aproximado en ZUNZUNIFY</Text>
      </G>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={[st.wrap, { flex: 1, backgroundColor: C.card, marginBottom: 12 }]}>
          <Text style={st.wrapL}>ARTISTA Nº 1</Text>
          <Text numberOfLines={2} style={[st.wrapB, { fontSize: 20, lineHeight: 26 }]}>{s.arts[0][0]}</Text>
          <Text style={{ color: C.g, fontSize: 12 }}>{s.arts[0][1]} reproducciones</Text>
        </View>
        <View style={[st.wrap, { flex: 1, backgroundColor: C.card, marginBottom: 12 }]}>
          <Text style={st.wrapL}>GÉNERO FAVORITO</Text>
          <Text numberOfLines={2} style={[st.wrapB, { fontSize: 20, lineHeight: 26 }]}>{s.gens[0][0]}</Text>
        </View>
      </View>
      <Text style={[st.eyebrow, { marginTop: 10, marginBottom: 6 }]}>TUS CANCIONES TOP</Text>
      {s.songs.slice(0, 5).map(({ s: x, n }, i) => (
        <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}><Row s={x} i={i} on={A.cur?.id === x.id} onPress={() => A.play(s.songs.map(r => r.s), x.id, 'Tu resumen')} /></View>
          <Text style={{ color: C.p1, fontSize: 12, fontWeight: '700' }}>{n}×</Text>
        </View>
      ))}
      <Text style={{ color: C.g, fontSize: 12, marginTop: 14 }}>Los datos salen de lo que has reproducido en esta app y se guardan en tu dispositivo.</Text>
    </ScrollView>
  );
}

const EQ_B = ['60 Hz', '250 Hz', '1 kHz', '4 kHz', '12 kHz'];
const EQ_P = { flat: ['Plano', [0, 0, 0, 0, 0]], bass: ['Bajos', [6, 4, 0, 0, 0]], treble: ['Agudos', [0, 0, 0, 4, 6]], voice: ['Voz', [-2, 0, 4, 3, -1]], salsa: ['Salsa y Son', [3, 2, 0, 3, 4]], urban: ['Urbano', [6, 3, -1, 2, 3]] };
function Equalizer() {
  const A = useContext(Ctx);
  const { p, b } = A.eq;
  const setB = (i, d) => A.setEq({ p: 'custom', b: b.map((v, j) => (j === i ? Math.max(-8, Math.min(8, v + d)) : v)) });
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 190 }} showsVerticalScrollIndicator={false}>
      <View style={st.badge}><Text style={{ color: C.bg, fontSize: 10, fontWeight: '800', letterSpacing: 1 }}>BETA</Text></View>
      <Text style={{ color: C.g, lineHeight: 20, marginBottom: 16 }}>Tu ajuste se guarda en tu cuenta. El procesado del sonido se activa con el motor de audio nativo de la versión compilada de la app.</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
        {Object.entries(EQ_P).map(([k, [n, v]]) => <Chip key={k} on={p === k} t={n} onPress={() => A.setEq({ p: k, b: v })} />)}
        {p === 'custom' && <Chip on t="Personalizado" onPress={() => {}} />}
      </View>
      <GView style={[st.card, { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 18 }]}>
        {b.map((v, i) => (
          <View key={i} style={{ alignItems: 'center', flex: 1 }}>
            <Text style={{ color: C.p1, fontWeight: '800', fontSize: 12 }}>{v > 0 ? '+' : ''}{v} dB</Text>
            <View style={{ height: 140, width: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', marginVertical: 10, justifyContent: 'center' }}>
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: 70 + (v < 0 ? v * 8.75 : 0), height: Math.abs(v) * 8.75, backgroundColor: C.p1, borderRadius: 3 }} />
              <View style={{ position: 'absolute', left: -4, right: -4, top: 69, height: 2, backgroundColor: 'rgba(255,255,255,0.25)' }} />
            </View>
            <T onPress={() => setB(i, 1)} style={{ padding: 6 }}><I name="add-circle-outline" size={24} color={C.w} /></T>
            <T onPress={() => setB(i, -1)} style={{ padding: 6 }}><I name="remove-circle-outline" size={24} color={C.w} /></T>
            <Text style={{ color: C.g, fontSize: 10, marginTop: 4 }}>{EQ_B[i]}</Text>
          </View>
        ))}
      </GView>
    </ScrollView>
  );
}
function LinkOpen() {
  const A = useContext(Ctx);
  const [v, setV] = useState('');
  return (
    <View style={{ marginTop: 6 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <TextInput value={v} onChangeText={setV} placeholder="Pega un enlace zunzunify://…" placeholderTextColor={C.g} autoCapitalize="none" autoCorrect={false} style={[st.input, { flex: 1 }]} />
        <T onPress={() => { if (A.openLink(v)) setV(''); else A.toast('Enlace no válido'); }}>
          <G colors={GR} style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' }}><I name="arrow-forward" size={24} color={C.bg} /></G>
        </T>
      </View>
      <Text style={{ color: C.g, fontSize: 12, marginTop: 6 }}>Canciones, artistas, álbumes y playlists compartidos por otros usuarios.</Text>
    </View>
  );
}
function Settings() {
  const A = useContext(Ctx);
  const dlSec = A.dl.reduce((n, id) => n + (A.songs.find(x => x.id === id)?.d || 0), 0);
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 170 }}>
      <SH t="Idioma" />
      <SRow ic="language" t="Idioma" sub={LANG === 'en' ? 'English' : 'Español'} onPress={() => setLang(LANG === 'en' ? 'es' : 'en')} />
      <SH t="Cuenta" />
      <SRow ic="person-outline" t={A.me.name} sub={`${A.me.handle ? A.me.handle + ' · ' : ''}Edítalo en tu perfil`} />
      <SRow ic="diamond-outline" t={`Plan ${PM[A.plan].n}`} sub="Ver o cambiar de plan" onPress={A.premium} />

      <SH t="Calidad de audio" />
      <View style={{ flexDirection: 'row', gap: 8, marginVertical: 8 }}>
        {KBS.map(k => (
          <T key={k} onPress={() => A.setQual(k)} style={[st.chip, { flex: 1, alignItems: 'center', backgroundColor: A.qual === k ? C.p2 : C.card, opacity: k > A.maxKb ? 0.55 : 1 }]}>
            <Text style={{ color: A.qual === k ? C.bg : C.w, fontWeight: '800' }}>{k} kbps</Text>
            <Text style={{ color: A.qual === k ? C.bg : C.g, fontSize: 11 }}>{QN[k]}</Text>
          </T>
        ))}
      </View>
      <Text style={{ color: C.g, fontSize: 12 }}>{A.canDl ? `≈ ${mb(240, A.qual)} MB por canción de 4 min · Tu plan llega hasta ${A.maxKb} kbps` : 'Calidad fija en 128 kbps con el plan Gratis. Sube a Oyente para descargar y elegir calidad.'}</Text>
      <SRow ic="cellular-outline" t="Ahorro de datos" sub="Usa la calidad más baja (128 kbps). Ideal para 3G/4G lento." right={<SSw v={A.saver} set={A.setSaver} />} />

      <SH t="Reproducción" />
      <SRow ic="infinite-outline" t="Reproducción automática" sub="Al terminar la cola, sigue con canciones parecidas" right={<SSw v={A.autoplay} set={A.setAutoplay} />} />
      <SRow ic="options-outline" t="Ecualizador" sub={`Beta · ${A.eq.p === 'custom' ? 'Personalizado' : EQ_P[A.eq.p][0]}`} onPress={() => A.push('eq')} />
      <Text style={{ color: C.w, fontWeight: '700', marginTop: 12 }}>Fundido entre canciones</Text>
      <View style={{ flexDirection: 'row', gap: 8, marginVertical: 8 }}>
        {[0, 3, 6, 9, 12].map(n => <Chip key={n} on={A.xfade === n} t={n === 0 ? 'No' : `${n} s`} onPress={() => A.setXfade(n)} />)}
      </View>
      <SH t="Enlaces" />
      <LinkOpen />
      <SRow ic="eye-off-outline" t="Sesión privada" sub="No guarda historial ni estadísticas mientras esté activa" right={<SSw v={A.priv} set={A.setPriv} />} />
      <SRow ic="cloud-offline-outline" t="Modo offline" sub="Solo canciones descargadas (planes de pago)" right={<SSw v={A.offline} set={A.setOff} />} />
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
        <I name="volume-medium-outline" size={22} color={C.g} style={{ width: 32 }} />
        <VolBar v={A.volume} set={A.setVolume} />
      </View>
      <Text style={{ color: C.g, fontSize: 12 }}>El volumen se aplica a las canciones que tengan audio real (campo url).</Text>

      <SH t="Biblioteca" />
      <SRow ic="eye-off-outline" t="Canciones ocultas" sub={`${A.hidden.length} canciones`} onPress={A.hidden.length ? A.unhideAll : undefined} right={A.hidden.length ? <Text style={{ color: C.p1, fontWeight: '700' }}>Restaurar</Text> : null} />

      <SH t="Almacenamiento" />
      <SRow ic="download-outline" t="Descargas" sub={`${A.dl.length} canciones · ≈ ${mb(dlSec, A.qual)} MB`} right={null} />
      {A.dl.length > 0 && <SRow ic="trash-outline" col="#FF7A7A" t="Quitar todas las descargas" onPress={A.clearDl} right={null} />}

      <SH t="Privacidad" />
      <SRow ic="time-outline" t="Borrar historial de reproducción" onPress={A.clearRecents} right={null} />
      <SRow ic="search-outline" t="Borrar historial de búsqueda" onPress={() => { A.setHist([]); A.toast('Historial de búsqueda borrado'); }} right={null} />

      <SH t="Acerca de" />
      <SRow ic="information-circle-outline" t="ZUNZUNIFY" sub="Versión 1.0.0" right={null} />
      <Btn ghost onPress={A.logout} style={{ marginTop: 18 }}><BT ghost t="Cerrar sesión" /></Btn>
    </ScrollView>
  );
}

// Selector de salida de audio (estilo Apple Music): este teléfono + dispositivo Bluetooth conectado
function OutputSheet({ onClose }) {
  const A = useContext(Ctx);
  const d = A.btDevice;
  const row = (kind, name, sub, active, onPress) => (
    <T key={name} onPress={onPress} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
      <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? C.p1 : 'rgba(255,255,255,0.1)' }}>
        <DevIcon kind={kind} size={26} color={active ? C.bg : C.w} />
      </View>
      <View style={{ flex: 1, marginLeft: 14 }}>
        <Text numberOfLines={1} style={{ color: active ? C.p1 : C.w, fontSize: 16, fontWeight: '800' }}>{name}</Text>
        <Text style={{ color: C.g, fontSize: 12, marginTop: 1 }}>{sub}</Text>
      </View>
      {active && <I name="checkmark" size={22} color={C.p1} />}
    </T>
  );
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 60, justifyContent: 'flex-end' }}>
      <T activeOpacity={1} onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' }} />
      <View style={{ backgroundColor: '#10242C', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, paddingBottom: 36 }}>
        <View style={{ alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', marginBottom: 16 }} />
        <Text style={{ color: C.w, fontSize: 20, fontWeight: '800', marginBottom: 6 }}>Reproducir en</Text>
        {row('phone', 'Este teléfono', 'Altavoz del dispositivo', !d, () => { A.setBtDevice(null); onClose(); })}
        {d ? row(devKind(d), d.name, 'Bluetooth · Conectado', true, onClose)
          : <Text style={{ color: C.g, fontSize: 13, marginTop: 8, lineHeight: 19 }}>Conecta unos auriculares o un altavoz Bluetooth y aparecerán aquí.</Text>}
      </View>
    </View>
  );
}

// Tarjeta para compartir letras (como Spotify / Apple Music): portada + título al lado + fragmento de la letra
function LyricShare({ song, lines, onClose }) {
  const A = useContext(Ctx);
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const cw = Math.min(SW - 56, 340);
  const len = lines.join(' ').length;
  const fs = len > 150 ? 20 : len > 90 ? 24 : 28;
  const go = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!ViewShot || !Sharing) throw new Error('sin-librerias');
      const uri = await ViewShot.captureRef(ref, { format: 'png', quality: 1 });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Compartir letra' });
    } catch (e) {
      try { await Share.share({ message: `“${lines.join('\n')}”\n\n${song.t} — ${song.a}\nEscúchala en ZUNZUNIFY ${LINK}song/${song.id}` }); A.toast('Se compartió como texto'); } catch (e2) {}
    }
    setBusy(false);
  };
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 70, backgroundColor: 'rgba(0,0,0,0.9)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <View ref={ref} collapsable={false} style={{ width: cw, borderRadius: 24, overflow: 'hidden' }}>
        <G colors={[song.c, '#0B1D24']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 22 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' }}><Cover c={song.c} size={64} r={0} /></View>
            <View style={{ flex: 1, marginLeft: 14 }}>
              <Text numberOfLines={2} style={{ color: '#fff', fontSize: 18, fontWeight: '900' }}>{song.t}</Text>
              <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,0.8)', fontSize: 14, marginTop: 2 }}>{song.a}</Text>
            </View>
          </View>
          <Text style={{ color: '#fff', fontSize: fs, fontWeight: '900', lineHeight: fs * 1.28, marginTop: 30, marginBottom: 30 }}>{lines.join('\n')}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <ZunzunLogo size={36} />
            <Text style={{ color: '#fff', fontWeight: '800', letterSpacing: 4, fontSize: 12, marginLeft: 8 }}>ZUNZUNIFY</Text>
          </View>
        </G>
      </View>
      <View style={{ width: cw, marginTop: 20 }}>
        <Btn off={busy} onPress={go}><BT t={busy ? 'Preparando…' : 'Compartir'} /></Btn>
        <View style={{ height: 10 }} />
        <Btn ghost onPress={onClose}><BT ghost t="Cancelar" /></Btn>
      </View>
    </View>
  );
}

// Halo del botón de reproducir: pulsa al compás (BPM) de la canción mientras suena
const BPMS = { Salsa: 180, Son: 120, Timba: 104, Reparto: 96, 'Reguetón cubano': 94, Trova: 72, Bolero: 68, Rumba: 112, 'Jazz cubano': 92, 'Hip hop cubano': 90, Songo: 108, Local: 100 };
const bpmOf = sg => {
  if (sg && BPMS[sg.g]) return BPMS[sg.g];
  let h = 0; String(sg ? sg.id : 0).split('').forEach(ch => { h = (h * 31 + ch.charCodeAt(0)) % 997; });
  return 84 + (h % 48);
};
const BeatHalo = ({ playing, bpm, size = 76, children }) => {
  const a = useRef(new Animated.Value(0)).current;
  const k = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    a.stopAnimation(); k.stopAnimation(); a.setValue(0); k.setValue(0);
    if (!playing) return undefined;
    const beat = Math.max(300, Math.round(60000 / bpm));
    const loop = Animated.loop(Animated.parallel([
      Animated.timing(a, { toValue: 1, duration: beat, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(k, { toValue: 1, duration: 80, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(k, { toValue: 0, duration: beat - 80, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]));
    loop.start();
    return () => loop.stop();
  }, [playing, bpm]);
  const ring = (to, o0) => ({ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: C.p1, opacity: a.interpolate({ inputRange: [0, 1], outputRange: [o0, 0] }), transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, to] }) }] });
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {playing && <Animated.View pointerEvents="none" style={ring(2.0, 0.28)} />}
      {playing && <Animated.View pointerEvents="none" style={ring(1.55, 0.45)} />}
      <Animated.View style={{ transform: [{ scale: k.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] }}>{children}</Animated.View>
    </View>
  );
};
function Full({ close }) {
  const A = useContext(Ctx);
  const [tab, setTab] = useState('play');
  const [pick, setPick] = useState(false);
  const [sel, setSel] = useState([]);
  const [card, setCard] = useState(false);
  const [outOpen, setOutOpen] = useState(false);
  const [w, setW] = useState(1);
  const { cur, playing, pos, shuffle, repeat, queue, idx } = A;
  const liked = A.likes.includes(cur.id);
  const dl = A.dl.includes(cur.id);
  const busy = A.busy.includes(cur.id);
  const seekAt = e => A.seek(Math.max(0, Math.min(1, e.nativeEvent.locationX / w)) * cur.d);
  const cover = Math.min(SW - 48, 360);
  const left = A.sleepEnd ? Math.max(1, Math.ceil((A.sleepEnd - Date.now()) / 60000)) : 0;
  const pct = `${Math.min(100, (pos / cur.d) * 100)}%`;
  const [lrc, setLrc] = useState(null);
  useEffect(() => {
    setLrc(null);
    if (isSynced(cur.lyrics) || cur.dz) return undefined; // las vistas previas de 30 s no se pueden sincronizar
    let on = true;
    lrcFetch(cur).then(r => { if (on) setLrc(r); });
    return () => { on = false; };
  }, [cur?.id]);
  // 1) letra propia con tiempos  2) sincronizada de LRCLIB  3) la letra sin tiempos, como respaldo
  const LL = isSynced(cur.lyrics) ? cur.lyrics : lrc || (Array.isArray(cur.lyrics) && cur.lyrics.length ? cur.lyrics : null);
  const lyr = LL ? LL.reduce((a, ln, i) => (ln.t <= pos ? i : a), -1) : -1;
  const lyRef = useRef(null);
  const lyY = useRef({});
  useEffect(() => { if (tab === 'lyrics' && lyr >= 0 && lyRef.current) { try { lyRef.current.scrollTo({ y: Math.max(0, (lyY.current[lyr] || 0) - 90), animated: true }); } catch (e) {} } }, [lyr, tab]);
  const togg = i => { if (sel.includes(i)) setSel(sel.filter(x => x !== i)); else if (sel.length >= 5) A.toast('Máximo 5 líneas'); else setSel([...sel, i]); };
  const ib = (name, on, onPress, badge) => (
    <T onPress={onPress} style={{ padding: 10, borderRadius: 22, backgroundColor: on ? `rgba(${C.rgb},0.14)` : 'transparent' }}>
      {name === 'lyrics' ? <LyricsIcon size={25} color={on ? C.p1 : C.w} /> : <I name={name} size={25} color={on ? C.p1 : C.w} />}
      {!!badge && <Text style={{ color: C.p1, fontSize: 10, fontWeight: '800', position: 'absolute', right: 0, top: 4 }}>{badge}</Text>}
    </T>
  );
  const shade = <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.38)' }} />;
  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <G colors={[cur.c + 'DD', C.bg, C.bg]} locations={[0, 0.55, 1]} style={[st.fill, { paddingHorizontal: 24, paddingTop: TOP }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <T onPress={close} style={{ padding: 8, marginLeft: -4 }}>
            <I name="chevron-down" size={28} color={C.w} />
          </T>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: '700', letterSpacing: 1.2 }}>{A.offline ? '🔌 OFFLINE · ' : ''}REPRODUCIENDO</Text>
            <Text numberOfLines={1} style={{ color: C.w, fontWeight: '800', fontSize: 13 }}>{A.src || 'Tu música'} · {A.qual} kbps</Text>
          </View>
          <T onPress={() => A.openSheet(cur)} style={{ padding: 8, marginRight: -4 }}>
            <I name="ellipsis-horizontal" size={24} color={C.w} />
          </T>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
          <View style={{ marginTop: 22, marginBottom: 22, alignItems: 'center' }}>
            {tab === 'play' && (
              <View style={{ shadowColor: cur.c, shadowOpacity: 0.6, shadowRadius: 32, shadowOffset: { width: 0, height: 14 }, elevation: 16 }}>
                {cur.cv && cur.canvasUrl && VideoMod ? <CanvasVideo key={cur.id} uri={cur.canvasUrl} size={cover} /> : (!CANVAS_SOLO_PLAN || A.canvas) ? <CanvasAuto key={cur.id} img={cur.img} c={cur.c} size={cover} /> : <Cover img={cur.img} c={cur.c} size={cover} r={24} />}
              </View>
            )}
            {tab === 'play' && !!cur.dz && (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 16 }}>
                <Tag t="DEEZER · VISTA PREVIA 30 S" col="#B467FF" />
                <T onPress={() => A.askSong('song', cur.t, cur.a, cur.did)} style={{ borderRadius: 16, borderWidth: 1, borderColor: C.p1, paddingHorizontal: 14, paddingVertical: 7 }}><Text style={{ color: C.p1, fontWeight: '800' }}>Pedir canción</Text></T>
              </View>
            )}
            {tab === 'play' && !!cur.free && <Text style={{ color: C.g, fontSize: 12, marginTop: 14 }}>Música libre · {cur.free}{cur.lic ? ' · Creative Commons' : ''}</Text>}
            {tab === 'lyrics' && (
              <View style={{ width: '100%', height: cover + 40, backgroundColor: cur.c, borderRadius: 12, overflow: 'hidden' }}>
                {shade}
                <ScrollView ref={lyRef} contentContainerStyle={{ padding: 22, paddingTop: 60, paddingBottom: 50 }} showsVerticalScrollIndicator={false} nestedScrollEnabled>
                  {LL ? LL.map((ln, i) => (
                    <Text key={i} onLayout={e => { lyY.current[i] = e.nativeEvent.layout.y; }} onPress={() => (pick ? togg(i) : A.seek(ln.t))} style={{ fontSize: 27, fontWeight: '800', lineHeight: 36, marginBottom: 16, color: pick ? (sel.includes(i) ? '#fff' : 'rgba(255,255,255,0.5)') : (i === lyr ? '#fff' : 'rgba(255,255,255,0.42)'), backgroundColor: pick && sel.includes(i) ? 'rgba(255,255,255,0.22)' : 'transparent' }}>{ln.l}</Text>
                  )) : (
                    <>
                      <Text style={{ color: '#fff', fontSize: 27, fontWeight: '800', lineHeight: 36 }}>Letra no disponible para esta canción</Text>
                      <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 15, lineHeight: 22, marginTop: 12 }}>Las letras con licencia llegarán pronto.</Text>
                    </>
                  )}
                </ScrollView>
                {pick ? (
                  <>
                    <View style={{ position: 'absolute', top: 14, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 }}>
                      <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Toca las líneas · {sel.length}/5</Text>
                      <T onPress={() => { setPick(false); setSel([]); }}><Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Cancelar</Text></T>
                    </View>
                    <View style={{ position: 'absolute', left: 14, right: 14, bottom: 14 }}>
                      <Btn off={!sel.length} onPress={() => setCard(true)}><BT t={`Compartir letra (${sel.length})`} /></Btn>
                    </View>
                  </>
                ) : (
                  <T onPress={() => (LL ? (setPick(true), setSel([])) : A.share(cur))} style={{ position: 'absolute', top: 14, right: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 }}>
                    <I name="share-outline" size={18} color="#fff" />
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13, marginLeft: 6 }}>Compartir</Text>
                  </T>
                )}
              </View>
            )}
            {tab === 'queue' && (
              <ScrollView style={[st.panel, { flex: 0, height: cover + 40, width: '100%' }]} nestedScrollEnabled>
                <Text style={{ color: C.g, fontWeight: '700', marginBottom: 4 }}>Reproduciendo ahora</Text>
                <Row s={cur} on onPress={() => {}} />
                <View style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 8 }}>
                  <Text style={{ color: C.g, fontWeight: '700', flex: 1 }}>A continuación · {Math.max(0, queue.length - idx - 1)}</Text>
                  {queue.length - idx > 1 && <T onPress={A.clearQ}><Text style={{ color: C.p1, fontWeight: '700' }}>Limpiar cola</Text></T>}
                </View>
                {queue.slice(idx + 1).map((s, j) => (
                  <View key={idx + 1 + j} style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}><Row s={s} onPress={() => A.jump(idx + 1 + j)} /></View>
                    <T onPress={() => A.moveQ(idx + 1 + j, -1)} style={{ padding: 4 }}><I name="chevron-up" size={18} color={C.g} /></T>
                    <T onPress={() => A.moveQ(idx + 1 + j, 1)} style={{ padding: 4 }}><I name="chevron-down" size={18} color={C.g} /></T>
                    <T onPress={() => A.rmQ(idx + 1 + j)} style={{ padding: 6 }}><I name="close" size={20} color={C.g} /></T>
                  </View>
                ))}
              </ScrollView>
            )}
            {tab === 'sleep' && (
              <View style={[st.panel, { flex: 0, width: '100%' }]}>
                <Text style={{ color: C.w, fontWeight: '800', fontSize: 18, marginBottom: 6 }}>Temporizador de sueño</Text>
                {!!left && <Text style={{ color: C.p1, marginBottom: 8 }}>Se detiene en ~{left} min</Text>}
                {A.sleepTrack && <Text style={{ color: C.p1, marginBottom: 8 }}>Se detiene al final de esta canción</Text>}
                {[0, 5, 15, 30, 45, 60, 'end'].map(m => (
                  <T key={m} onPress={() => { A.setSleep(m); setTab('play'); }} style={{ paddingVertical: 12 }}>
                    <Text style={{ color: C.w, fontSize: 16 }}>{m === 0 ? 'Desactivar' : m === 'end' ? 'Al final de la canción' : `${m} minutos`}</Text>
                  </T>
                ))}
              </View>
            )}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.w, fontSize: 24, fontWeight: '800' }} numberOfLines={1}>{cur.t}</Text>
              <T onPress={() => A.goArtist(cur.a)}><Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 16, marginTop: 2 }}>{cur.a}</Text></T>
            </View>
            <DlBtn dl={dl} busy={busy} onPress={() => A.toggleDl(cur.id)} size={28} />
            <LikeBtn on={liked} onPress={() => A.toggleLike(cur.id)} size={28} />
          </View>

          <View
            onLayout={e => setW(e.nativeEvent.layout.width)}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={seekAt}
            onResponderMove={seekAt}
            style={{ height: 36, justifyContent: 'center', marginTop: 12 }}>
            <View pointerEvents="none">
              <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' }}>
                <View style={{ height: 5, borderRadius: 3, backgroundColor: '#fff', width: pct, opacity: 0.95 }} />
              </View>
              <View style={{ position: 'absolute', left: pct, marginLeft: -8, top: -5, width: 15, height: 15, borderRadius: 8, backgroundColor: '#fff',
                             shadowColor: '#fff', shadowOpacity: 0.5, shadowRadius: 6, shadowOffset: { width: 0, height: 0 }, elevation: 6 }} />
            </View>
          </View>
          {/* Tiempo */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
            <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '600' }}>{fmt(pos)}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '600' }}>{fmt(cur.d)}</Text>
          </View>

          {/* Controles principales */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 14 }}>
            <T onPress={() => A.setShuffle(s => !s)} style={{ padding: 10, borderRadius: 20 }}>
              <I name="shuffle" size={24} color={shuffle ? C.p1 : 'rgba(255,255,255,0.75)'} />
              {shuffle && <View style={{ position: 'absolute', bottom: 5, left: '50%', marginLeft: -2, width: 4, height: 4, borderRadius: 2, backgroundColor: C.p1 }} />}
            </T>
            <T onPress={A.prev} style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
              <I name="play-skip-back" size={26} color="#fff" />
            </T>
            <BeatHalo playing={!!playing} bpm={bpmOf(cur)}>
              <T onPress={A.toggle} activeOpacity={0.82}
                 style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
                          shadowColor: C.p1, shadowOpacity: 0.6, shadowRadius: 22, shadowOffset: { width: 0, height: 4 }, elevation: 10 }}>
                <I name={playing ? 'pause' : 'play'} size={36} color="#000" style={playing ? null : { marginLeft: 4 }} />
              </T>
            </BeatHalo>
            <T onPress={() => A.next(true)} style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
              <I name="play-skip-forward" size={26} color="#fff" />
            </T>
            <T onPress={() => A.setRepeat(r => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))} style={{ padding: 10, borderRadius: 20 }}>
              <I name={repeat === 'one' ? 'repeat-one' : 'repeat'} size={24} color={repeat === 'off' ? 'rgba(255,255,255,0.75)' : C.p1} />
              
            </T>
          </View>

          {/* Fila de acciones secundarias: salida de audio a la izquierda; letras, timer, compartir y cola a la derecha */}
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 16 }}>
            <T onPress={() => setOutOpen(true)} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingRight: 10, flexShrink: 1 }}>
              <BtIcon device={A.btDevice} size={26} color={A.btDevice ? C.p1 : 'rgba(255,255,255,0.85)'} />
              {!!A.btDevice && <Text numberOfLines={1} style={{ color: C.p1, fontSize: 12, fontWeight: '800', marginLeft: 8, maxWidth: 120 }}>{A.btDevice.name}</Text>}
            </T>
            <View style={{ flex: 1 }} />
            {ib('lyrics', tab === 'lyrics', () => setTab(tab === 'lyrics' ? 'play' : 'lyrics'))}
            {ib('time-outline', !!left || A.sleepTrack || tab === 'sleep', () => setTab(tab === 'sleep' ? 'play' : 'sleep'), left ? `${left}m` : '')}
            {ib('share-outline', false, () => A.share(cur))}
            {ib('list', tab === 'queue', () => setTab(tab === 'queue' ? 'play' : 'queue'))}
          </View>

          {tab !== 'lyrics' && (
            <View style={{ backgroundColor: cur.c, borderRadius: 12, overflow: 'hidden', padding: 16 }}>
              {shade}
              <Text style={{ color: '#fff', fontSize: 15, fontWeight: '800', marginBottom: 12 }}>Vista previa de la letra</Text>
              {LL ? LL.slice(Math.max(0, lyr), Math.max(0, lyr) + 3).map((ln, i) => (
                <Text key={i} numberOfLines={2} style={{ color: i === 0 && lyr >= 0 ? '#fff' : 'rgba(255,255,255,0.5)', fontSize: 20, fontWeight: '800', lineHeight: 28 }}>{ln.l}</Text>
              )) : (
                <Text style={{ color: '#fff', fontSize: 20, fontWeight: '800', lineHeight: 28 }}>Letra no disponible para esta canción</Text>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 14 }}>
                <T onPress={() => setTab('lyrics')} style={{ backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8 }}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Mostrar más</Text>
                </T>
                <View style={{ flex: 1 }} />
                <T onPress={() => A.share(cur)} style={{ backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 18, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                  <I name="share-outline" size={19} color="#fff" />
                </T>
              </View>
            </View>
          )}
        </ScrollView>
      </G>
      {outOpen && <OutputSheet onClose={() => setOutOpen(false)} />}
      {card && <LyricShare song={cur} lines={[...sel].sort((x, y) => x - y).map(i => LL[i].l)} onClose={() => { setCard(false); setPick(false); setSel([]); }} />}
      <Sheet show />
      {A.msg && <View style={st.toast}><Text style={{ color: C.bg, fontWeight: '700' }}>{A.msg}</Text></View>}
    </Modal>
  );
}


function AppMain() {
  const [phase, setPhase] = useState('splash');
  const [ready, setReady] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [uid, setUid] = useState(null);
  const [keep, setKeep] = useState(false);
  const loaded = useRef(null);
  const [tab, setTab] = useState('home');
  const [stack, setStack] = useState([]);
  const [localSongs, setSongs] = useState(S);
  const [cloud, setCloud] = useState([]); // canciones publicadas por artistas
  const [q, setQ] = useState('');
  const [hist, setHist] = useState([]);
  const [likes, setLikes] = useState([]);
  const [dl, setDl] = useState([]);
  const [busy, setBusy] = useState([]);
  const [recents, setRecents] = useState([]);
  const [playlists, setPlaylists] = useState([]);
  const [following, setFollowing] = useState([]);
  const [pc, setPc] = useState({});
  const [rt, setRt] = useState({});         // estrellas que puso el usuario
  const [saved, setSaved] = useState([]);   // playlists y mixes oficiales guardados
  const [charts, setCharts] = useState(null); // rankings de la comunidad (Supabase)
  const sent = useRef({ uid: null, m: {} });
  const [plog, setPlog] = useState({});
  const [flog, setFlog] = useState({});
  const [quality, setQuality] = useState(128);
  const [saver, setSaver] = useState(false);
  const [offline, setOffline] = useState(false);
  const [adm, setAdm] = useState({ artists: [], albums: [], songs: [] }); // catálogo del admin
  const [freeHome, setFreeHome] = useState({ free: [], dz: [] }); // música libre y Deezer para descubrir
  const [avisos, setAvisos] = useState([]); // pedidos que ya están disponibles
  const [admin, setAdmin] = useState(false);
  const [users, setUsers] = useState([]); // solo cuentas reales de Supabase
  const [pays, setPays] = useState([]);
  const [authNotice, setAuthNotice] = useState(''); // error de acceso que llega fuera de la pantalla
  const [msg, setMsg] = useState(null);
  const [celOn, setCelOn] = useState(false);
  const badgeTarget = useRef(null);
  const pushT = useRef(null);
  const pendingAuth = useRef(null);
  const authSeen = useRef(null);
  const [authTick, setAuthTick] = useState(0);
  const finishRef = useRef(null);
  const expireRef = useRef(() => {});
  const quiet = useRef(false);
  const [queue, setQueue] = useState(S);
  const [idx, setIdx] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState('off');
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [src, setSrc] = useState('');
  const [sleepEnd, setSleepEnd] = useState(null);
  const sleepRef = useRef(null);
  const [hidden, setHidden] = useState([]);
  const [pinned, setPinned] = useState([]);
  const [priv, setPriv] = useState(false);
  const [autoplay, setAutoplay] = useState(true);
  const [volume, setVolume] = useState(1);
  const [seen, setSeen] = useState([]);
  const [sleepTrack, setSleepTrack] = useState(false);
  const [xfade, setXfade] = useState(0);
  const [eq, setEq] = useState({ p: 'flat', b: [0, 0, 0, 0, 0] });
  const pendingLink = useRef(null);
  const [linkTick, setLinkTick] = useState(0);
  const [btDevice, setBtDevice] = useState(null);   // dispositivo BT activo
  const [ssec, setSsec] = useState('home');          // sección abierta del Estudio de Artista
  const admSongs = [...adm.songs].sort((a, b) => (a.album_id - b.album_id) || (a.track - b.track)).map(r => admSong(r, adm));
  const songs = [...localSongs, ...cloud.map(r => cloudSong(r, uid)), ...admSongs];

  const me = users.find(u => u.id === uid) || { id: 0, name: '', plan: 'free', aplan: null, exp: null };
  const plan = me.exp && me.exp < Date.now() ? 'free' : me.plan;
  applyTheme(plan !== 'free');
  // Celebración de verificación: una sola vez, cuando el artista (plan de pago) llega a 50 mil seguidores
  useEffect(() => {
    if (phase === 'app' && uid && isGold(me) && !me.cel && !celOn) {
      setUsers(l => l.map(u => (u.id === uid ? { ...u, cel: true } : u)));
      setOpen(false); setStack([{ n: 'profile' }]); setCelOn(true);
    }
  }, [phase, uid, me.followers, me.aplan, me.cel]);
  // Perfil en la nube: nombre, planes y seguidores
  useEffect(() => {
    if (!ready || !isCloud(uid) || loaded.current !== uid) return;
    const t = setTimeout(() => { sbPatch(uid, { name: me.name, followers: me.followers || 0, cel: !!me.cel }); }, 1500);
    return () => clearTimeout(t);
  }, [ready, uid, me.name, me.plan, me.aplan, me.exp, me.followers, me.cel]);
  const endCel = () => { quiet.current = true; setCelOn(false); setTimeout(() => { quiet.current = false; }, 1500); };
  const maxKb = planKb(plan, me.aplan); // 128 Gratis · 256 VIP/Premium · 320 Ultra, Familiar, Artista Pro/Estrella
  const canDl = maxKb > 128; // Gratis: solo streaming, sin descargas y sin elegir calidad
  const canOff = canDl;
  const canvas = plan === 'ultra' || plan === 'fam';
  const canUlt = plan === 'ultra';
  const qual = !canDl || saver ? 128 : Math.min(quality, maxKb);
  const avail = (offline ? songs.filter(s => dl.includes(s.id)) : songs).filter(s => !hidden.includes(s.id) && (!s.x || offline)); // la música externa no mezcla con el catálogo de Zunzunify
  const cur = idx === null ? null : queue[idx];
  const curUrl = cur?.url && (cur.cloud || cur.adm) ? `${cur.url}&q=${qual}` : cur?.url; // la nube sirve la versión de 128/256/320 que toca según el plan
  const player = useAudioPlayer(curUrl ? { uri: curUrl } : null);
  const R = useRef({});
  R.current = { queue, idx, repeat, shuffle, cur, autoplay, avail, sleepTrack };

  const toast = m => { setMsg(m); setTimeout(() => setMsg(null), 2200); };

  const applyData = d => {
    setLikes(d.likes || []); setDl(d.dl || []); setRecents(d.recents || []); setPlaylists(d.playlists || []); setFollowing(d.following || []);
    setPc(d.pc || {}); setRt(d.rt || {}); setSaved(d.saved || []); setPlog(d.plog || {}); setFlog(d.flog || {}); setHist(d.hist || []); setQuality(normQ(d.quality)); setSaver(!!d.saver); setOffline(!!d.offline);
    setSongs([...S, ...(d.mine || []), ...(d.ext || [])]); setHidden(d.hidden || []); setPinned(d.pinned || []); setSeen(d.seen || []);
    setPriv(!!d.priv); setAutoplay(d.autoplay != null ? d.autoplay : true); setVolume(d.volume != null ? d.volume : 1);
    setXfade(d.xfade || 0); setEq(d.eq || { p: 'flat', b: [0, 0, 0, 0, 0] });
  };
  const readAcc = async id => { try { const raw = await AsyncStorage.getItem(UKEY + id); return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; } };
  const openAcc = async (id, k) => {
    const d = await readAcc(id);
    loaded.current = id; applyData(d); setKeep(k); setUid(id); setStack([]); setTab('home'); setPhase('app');
  };

  // Cargar cuentas guardadas + splash de ~2.6 segundos
  useEffect(() => {
    let alive = true;
    if (Platform.OS === 'android' && ExpoAudio.requestNotificationPermissionsAsync) ExpoAudio.requestNotificationPermissionsAsync().catch(() => {});
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(() => {});
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(GKEY);
        if (raw && alive) {
          const d = JSON.parse(raw);
          // Solo se conservan cuentas de Supabase; cualquier acceso local antiguo se descarta
          const real = (d.users || []).filter(u => isCloud(u.id)).map(({ pass, ...u }) => u);
          setUsers(real); d.pays && setPays(d.pays.filter(p => isCloud(p.uid)));
          try { const t = await AsyncStorage.getItem(SBKEY); if (t) SBT = JSON.parse(t); } catch (e) {}
          if (isCloud(d.session) && SBT.r && real.some(u => u.id === d.session)) {
            const ud = await readAcc(d.session);
            loaded.current = d.session; applyData(ud); setKeep(true); setUid(d.session);
            if (isCloud(d.session)) {
              try {
                (async () => {
                  const ok = await sbRefresh();
                  if (!ok) { if (sbRevoked && alive) expireRef.current(); return; }
                  const p = await sbProfile(d.session); if (!p || !alive) return;
                  setUsers(l => l.map(x => (x.id === d.session ? { ...x, name: p.name || x.name, plan: p.plan || 'free', aplan: p.aplan || null, exp: p.exp || null, followers: p.followers || 0, cel: !!p.cel || x.cel, photo: x.photo || p.avatar || undefined } : x)));
                  if (((p.data || {})._t || 0) > (ud._t || 0)) { applyData(p.data); AsyncStorage.setItem(UKEY + d.session, JSON.stringify(p.data)).catch(() => {}); }
                })();
              } catch (e) {}
            }
          }
        }
      } catch (e) {}
      if (alive) setReady(true);
    })();
    const t = setTimeout(() => setSplashDone(true), 3900);
    return () => { alive = false; clearTimeout(t); };
  }, []);
  useEffect(() => { if (splashDone && ready) setPhase(uid ? 'app' : 'login'); }, [splashDone, ready]);
  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(GKEY, JSON.stringify({ users, pays, session: keep ? uid : null })).catch(() => {});
  }, [ready, users, pays, uid, keep]);
  useEffect(() => {
    if (!ready || !uid || loaded.current !== uid) return;
    const d = { rt, saved, likes, dl, recents, playlists, following, pc, plog, flog, hist, quality, saver, offline, hidden, pinned, priv, autoplay, volume, seen, xfade, eq, mine: localSongs.filter(s => s.mine && !s.cloud), ext: localSongs.filter(s => s.x).slice(-200).map(s => (s.dz ? { ...s, url: null } : s)), _t: Date.now() };
    AsyncStorage.setItem(UKEY + uid, JSON.stringify(d)).catch(() => {});
    if (isCloud(uid)) {
      clearTimeout(pushT.current);
      pushT.current = setTimeout(() => { const body = JSON.stringify(d).length > 1500000 ? { ...d, mine: [] } : d; sbPatch(uid, { data: body }); }, 2500);
    }
  }, [ready, uid, rt, saved, likes, dl, recents, playlists, following, pc, plog, flog, hist, quality, saver, offline, localSongs, hidden, pinned, priv, autoplay, volume, seen, xfade, eq]);

  // Canciones de artistas: primero las guardadas en el teléfono y luego las del servidor
  const saveCloud = l => { AsyncStorage.setItem(CLOUDKEY, JSON.stringify(l)).catch(() => {}); return l; };
  const loadCloud = async () => {
    try {
      const r = await fetch(UP_URL, { headers: { apikey: SB_KEY } });
      const j = r.ok ? await r.json() : null;
      if (Array.isArray(j)) setCloud(saveCloud(j));
    } catch (e) {}
  };
  useEffect(() => {
    AsyncStorage.getItem(CLOUDKEY).then(v => { if (v) setCloud(c => (c.length ? c : JSON.parse(v))); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (phase !== 'app') return;
    loadCloud();
    const t = setInterval(loadCloud, 120000);
    return () => clearInterval(t);
  }, [phase, uid]);
  // Catálogo del admin: lo ve todo el mundo; solo el admin puede cambiarlo
  const loadAdm = async () => {
    try {
      const r = await fetch(ADM_URL, { headers: { apikey: SB_KEY } });
      const j = r.ok ? await r.json() : null;
      if (j && Array.isArray(j.songs)) { setAdm(j); AsyncStorage.setItem(ADMKEY, JSON.stringify(j)).catch(() => {}); }
    } catch (e) {}
  };
  useEffect(() => {
    AsyncStorage.getItem(ADMKEY).then(v => { if (v) setAdm(a => (a.songs.length ? a : JSON.parse(v))); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (phase !== 'app') return;
    loadAdm();
    const t = setInterval(loadAdm, 120000);
    return () => clearInterval(t);
  }, [phase, uid]);
  // Avisos de pedidos: cuando el admin sube lo que pediste, aquí aparece en Novedades
  useEffect(() => { AsyncStorage.getItem(AVKEY).then(v => { if (v) setAvisos(JSON.parse(v)); }).catch(() => {}); }, []);
  useEffect(() => {
    if (phase !== 'app' || !isCloud(uid)) return;
    const check = async () => {
      const r = await admCall('?a=mis_avisos', {});
      const l = r.ok && r.j && Array.isArray(r.j.avisos) ? r.j.avisos : [];
      if (l.length) setAvisos(a => { const n = [...l.filter(x => !a.some(y => y.id === x.id)), ...a].slice(0, 50); AsyncStorage.setItem(AVKEY, JSON.stringify(n)).catch(() => {}); return n; });
    };
    check();
    const t = setInterval(check, 120000);
    return () => clearInterval(t);
  }, [phase, uid]);
  // Solo tu cuenta es admin: el servidor compara tu sesión con ADMIN_USER_ID (no se puede activar desde la app)
  useEffect(() => {
    if (phase !== 'app') return;
    if (!isCloud(uid)) { setAdmin(false); return; }
    admCall('?a=whoami', {}).then(r => setAdmin(!!(r.ok && r.j && r.j.admin)));
  }, [phase, uid]);
  // El plan de artista que vale es el del servidor (tabla artist_plans)
  useEffect(() => {
    if (phase !== 'app' || !isCloud(uid)) return;
    const check = async () => {
      const r = await sbCall('/rest/v1/artist_plans?user_id=eq.' + uid + '&select=plan,expires_at');
      const p = r.ok && Array.isArray(r.j) ? r.j[0] : null;
      if (!p) return;
      const ap = p.expires_at && new Date(p.expires_at).getTime() < Date.now() ? null : p.plan;
      setUsers(l => l.map(u => (u.id === uid && u.aplan !== ap ? { ...u, aplan: ap } : u)));
    };
    check();
    const t = setInterval(check, 60000);
    return () => clearInterval(t);
  }, [phase, uid]);

  // Plan y pagos: los decide el servidor (Bot 2 Pagos). La app solo los lee
  const loadPays = async () => {
    if (!isCloud(uid)) return;
    const r = await sbCall('/rest/v1/pagos?user_id=eq.' + uid + '&order=creado.desc&limit=30&select=id,user_id,plan,metodo,moneda,monto,estado,ref,txid,creado');
    if (!r.ok || !Array.isArray(r.j)) return;
    const rows = r.j.filter(x => x.estado !== 'vencido').map(payRow);
    setPays(l => [...rows, ...l.filter(x => x.uid !== uid)]);
  };
  const syncPlan = async () => {
    if (!isCloud(uid)) return;
    if (sbRevoked) return expireRef.current();
    const [pr, ar] = await Promise.all([sbCall('/rest/v1/profiles?id=eq.' + uid + '&select=plan,exp'), sbCall('/rest/v1/artist_plans?user_id=eq.' + uid + '&select=plan,expires_at')]);
    const p0 = pr.ok && Array.isArray(pr.j) ? pr.j[0] : null;
    if (p0) {
      const np = p0.plan || 'free', ne = p0.exp || null;
      setUsers(l => l.map(u => (u.id === uid && (u.plan !== np || (u.exp || null) !== ne) ? { ...u, plan: np, exp: ne } : u)));
    }
    const a0 = ar.ok && Array.isArray(ar.j) ? ar.j[0] : null;
    if (a0) {
      const ap = a0.expires_at && new Date(a0.expires_at).getTime() < Date.now() ? null : a0.plan;
      setUsers(l => l.map(u => (u.id === uid && u.aplan !== ap ? { ...u, aplan: ap } : u)));
    }
    await loadPays();
  };
  useEffect(() => {
    if (phase !== 'app' || !isCloud(uid)) return;
    syncPlan();
    const t = setInterval(syncPlan, 60000);
    return () => clearInterval(t);
  }, [phase, uid]);

  // Rankings de la comunidad: se leen al entrar y cada 5 minutos. Si el servidor no está listo, se usan los del teléfono
  const loadCharts = async () => {
    const r = await sbCall('/rest/v1/rpc/zz_charts', { method: 'POST', body: {} });
    if (!r.ok || !Array.isArray(r.j) || !r.j.length) return;
    const m = {};
    r.j.forEach(x => { m[x.song_id] = { p: Number(x.plays) || 0, l: Number(x.likes) || 0, rs: Number(x.rating_sum) || 0, rn: Number(x.rating_count) || 0 }; });
    setCharts(m);
  };
  useEffect(() => {
    if (phase !== 'app' || !isCloud(uid)) { setCharts(null); return; }
    loadCharts();
    const t = setInterval(loadCharts, 300000);
    return () => clearInterval(t);
  }, [phase, uid]);
  // Envía mi actividad de las canciones del catálogo (solo lo que cambió)
  useEffect(() => {
    if (!ready || !isCloud(uid) || loaded.current !== uid) return;
    const t = setTimeout(async () => {
      if (sent.current.uid !== uid) sent.current = { uid, m: {} };
      const old = sent.current.m; const rows = []; const sigs = {};
      S.forEach(x => {
        const row = { user_id: uid, song_id: x.id, plays: pc[x.id] || 0, liked: likes.includes(x.id), rating: rt[x.id] || 0 };
        const sig = `${row.plays}|${row.liked}|${row.rating}`;
        if (sig === old[x.id] || (old[x.id] === undefined && sig === '0|false|0')) return;
        rows.push(row); sigs[x.id] = sig;
      });
      if (!rows.length) return;
      const r = await sbCall('/rest/v1/song_stats?on_conflict=user_id,song_id', { method: 'POST', body: rows, prefer: 'resolution=merge-duplicates,return=minimal' });
      if (r.ok) Object.assign(old, sigs);
    }, 4000);
    return () => clearTimeout(t);
  }, [ready, uid, pc, likes, rt]);

  useEffect(() => {
    const take = u => {
      if (u.startsWith(AUTH_REDIRECT)) { authSeen.current = u; pendingAuth.current = u; setAuthTick(t => t + 1); return true; }
      return false;
    };
    Linking.getInitialURL().then(u => { if (u && !take(u)) pendingLink.current = u; }).catch(() => {});
    const sub = Linking.addEventListener('url', e => { if (!take(e.url)) { pendingLink.current = e.url; setLinkTick(t => t + 1); } });
    return () => { try { sub.remove(); } catch (e) {} };
  }, []);
  // Si Android cerró la app mientras estabas en Google, el acceso se termina aquí
  useEffect(() => {
    if (phase !== 'login' || !pendingAuth.current) return;
    const u = pendingAuth.current; pendingAuth.current = null;
    finishRef.current(u).then(e => { if (e) setAuthNotice(e); }).catch(x => setAuthNotice(String((x && x.message) || x)));
  }, [phase, authTick]);
  useEffect(() => {
    if (phase === 'app' && pendingLink.current) { const u = pendingLink.current; pendingLink.current = null; setTimeout(() => A.openLink(u), 300); }
  }, [phase, linkTick]);

  // Simulación de detección BT: en producción usarías react-native-bluetooth-classic o similar
  useEffect(() => {
    // Demo: simula un dispositivo BT conectado; en la APK real esto vendría de una API nativa
    const demos = [null, { name: 'AirPods Pro' }, { name: 'Sony WH-1000XM5' }, null, null];
    let i = 0;
    const t = setInterval(() => { setBtDevice(demos[i % demos.length]); i++; }, 15000);
    return () => clearInterval(t);
  }, []);

  // ===== Cuentas reales con Supabase Auth: Cuenta Zunzunify y Google =====
  const norm = h => (h || '').trim().toLowerCase();
  // Abre la cuenta: busca el perfil en Supabase; si es la primera vez, lo crea (con nombre y foto de Google)
  const cloudOpen = async (j, name) => {
    const id = j.user.id;
    const meta = j.user.user_metadata || {};
    const mail = norm(j.user.email);
    const viaGoogle = ((j.user.app_metadata || {}).providers || []).includes('google');
    const picture = String(meta.avatar_url || meta.picture || '').slice(0, 2000) || null;
    const nm = String(name || meta.full_name || meta.name || mail.split('@')[0] || 'Usuario').trim().slice(0, 80);
    const read = () => sbCall('/rest/v1/profiles?id=eq.' + id + '&select=*');
    const fail = (t, r) => { sbClear(); return r.status === 0 ? NETERR : `${t}: ${rawError(r)}`; };
    let r = await read();
    if (!r.ok || !Array.isArray(r.j)) return fail('No se pudo leer tu perfil', r);
    let p = r.j[0];
    if (!p) {
      const c = await sbCall('/rest/v1/profiles', { method: 'POST', body: { id, name: nm, handle: mail, avatar: picture }, prefer: 'return=minimal' });
      if (!c.ok && c.status !== 409) return fail('No se pudo crear tu perfil', c);
      r = await read();
      p = r.ok && Array.isArray(r.j) ? r.j[0] : null;
      if (!p) return fail('No se pudo crear tu perfil', c.ok ? r : c);
    } else if (!p.avatar && picture) {
      sbPatch(id, { avatar: picture });
      p = { ...p, avatar: picture };
    }
    const fresh = { id, name: p.name || nm, handle: mail, provider: viaGoogle ? 'google' : 'email', plan: p.plan || 'free', aplan: p.aplan || null, exp: p.exp || null, followers: p.followers || 0, cel: !!p.cel };
    setUsers(l => {
      const old = l.find(x => x.id === id);
      const u = { ...(old || {}), ...fresh, photo: (old && old.photo) || p.avatar || undefined };
      return old ? l.map(x => (x.id === id ? u : x)) : [...l, u];
    });
    const loc = await readAcc(id); const cd = p.data || {};
    if ((cd._t || 0) > (loc._t || 0)) { try { await AsyncStorage.setItem(UKEY + id, JSON.stringify(cd)); } catch (e) {} }
    setAuthNotice('');
    await openAcc(id, true);
    return null;
  };
  const enter = async (j, name) => { sbSet(j); return cloudOpen(j, name); };
  const post = (path, body) => sb(path, { method: 'POST', auth: false, body });
  const resetSession = useRef(null); // sesión temporal mientras se cambia la contraseña

  // --- Google: abre Google real y vuelve con un código que se canjea en Supabase (PKCE) ---
  const exchanged = useRef({}); // evita canjear dos veces el mismo código
  const finishGoogle = url => {
    const q = urlParams(url);
    if (q.error || q.error_code) return Promise.resolve(`Google: ${q.error_description || q.error}${q.error_code ? ` (${q.error_code})` : ''}`);
    if (!q.code) return Promise.resolve('Google volvió sin código de acceso');
    if (!exchanged.current[q.code]) {
      exchanged.current[q.code] = (async () => {
        const verifier = await AsyncStorage.getItem(PKCEKEY);
        if (!verifier) return null; // enlace viejo: ya se usó
        const r = await post('/auth/v1/token?grant_type=pkce', { auth_code: q.code, code_verifier: verifier });
        if (!r.ok || !r.j || !r.j.access_token) return r.status === 0 ? NETERR : 'Google: ' + rawError(r);
        await AsyncStorage.removeItem(PKCEKEY).catch(() => {});
        return enter(r.j);
      })();
    }
    return exchanged.current[q.code];
  };
  finishRef.current = finishGoogle;

  const auth = {
    google: async () => {
      // Si Google no está activado, se avisa aquí con el motivo real
      const cfg = await sb('/auth/v1/settings', { auth: false });
      if (cfg.status === 0) return NETERR;
      if (!cfg.ok) return 'Supabase: ' + rawError(cfg);
      if (!cfg.j || !cfg.j.external || !cfg.j.external.google) return 'Google no está activado en Supabase (Authentication > Sign In / Providers > Google)';
      const verifier = Array.from(Crypto.getRandomBytes(32), b => b.toString(16).padStart(2, '0')).join('');
      const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 });
      const challenge = hash.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      await AsyncStorage.setItem(PKCEKEY, verifier);
      exchanged.current = {}; authSeen.current = null;
      const url = `${SB_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(AUTH_REDIRECT)}&code_challenge=${challenge}&code_challenge_method=s256&prompt=select_account`;
      const res = await WebBrowser.openAuthSessionAsync(url, AUTH_REDIRECT);
      if (res.type === 'success' && res.url) return finishGoogle(res.url);
      // En algunos Android el regreso llega por el enlace justo después de cerrarse el navegador
      await new Promise(ok => setTimeout(ok, 2000));
      if (authSeen.current) return finishGoogle(authSeen.current);
      if (loaded.current) return null;
      return `Google no volvió a la app (resultado: ${res.type}). Si viste un error en la página, revisa que ${AUTH_REDIRECT} esté en Redirect URLs de Supabase`;
    },
    signIn: async (mail, pw) => {
      const em = norm(mail);
      if (!isEmail(em) || !pw) return 'Escribe tu correo y tu contraseña';
      const r = await post('/auth/v1/token?grant_type=password', { email: em, password: pw });
      if (r.ok && r.j && r.j.access_token) return enter(r.j);
      if (r.j && (r.j.error_code === 'email_not_confirmed' || /not confirmed/i.test(rawError(r)))) return 'confirm';
      return authError(r);
    },
    signUp: async (n, mail, pw) => {
      const em = norm(mail);
      if (n.trim().length < 2) return 'Escribe tu nombre';
      if (!isEmail(em)) return 'Escribe un correo válido';
      if (pw.length < 8) return 'La contraseña debe tener al menos 8 caracteres';
      const r = await post('/auth/v1/signup', { email: em, password: pw, data: { name: n.trim() } });
      if (!r.ok) return authError(r);
      if (r.j && r.j.access_token) return enter(r.j, n.trim()); // "Confirm email" desactivado
      const u = r.j && (r.j.user || r.j);
      if (u && Array.isArray(u.identities) && !u.identities.length) return 'Ya existe una cuenta con ese correo. Entra o recupera tu contraseña';
      return 'confirm';
    },
    confirm: async (mail, token) => {
      if (token.length < 6) return 'Escribe el código completo';
      const r = await post('/auth/v1/verify', { type: 'signup', email: norm(mail), token });
      return r.ok && r.j && r.j.access_token ? enter(r.j) : authError(r);
    },
    resend: async mail => {
      const r = await post('/auth/v1/resend', { type: 'signup', email: norm(mail) });
      return r.ok ? null : authError(r);
    },
    recover: async mail => {
      const em = norm(mail);
      if (!isEmail(em)) return 'Escribe un correo válido';
      resetSession.current = null;
      const r = await post('/auth/v1/recover', { email: em });
      return r.ok ? null : authError(r);
    },
    reset: async (mail, token, pw) => {
      const em = norm(mail);
      if (pw.length < 8) return 'La contraseña debe tener al menos 8 caracteres';
      let ses = resetSession.current && resetSession.current.email === em ? resetSession.current.j : null;
      if (!ses) {
        if (token.length < 6) return 'Escribe el código completo';
        const v = await post('/auth/v1/verify', { type: 'recovery', email: em, token });
        if (!v.ok || !v.j || !v.j.access_token) return authError(v);
        ses = v.j;
        // El código solo sirve una vez: si la contraseña es rechazada, se reintenta con esta sesión
        resetSession.current = { email: em, j: ses };
      }
      const r = await sb('/auth/v1/user', { method: 'PUT', token: ses.access_token, body: { password: pw } });
      if (!r.ok) return authError(r);
      resetSession.current = null;
      return enter(ses);
    },
  };

  // Conexión lenta en web: activa ahorro de datos
  useEffect(() => {
    const c = Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.connection;
    if (c && /(2g|3g)/.test(c.effectiveType || '')) setSaver(true);
  }, []);
  useEffect(() => { if (quality > maxKb) setQuality(maxKb); if (!canOff && offline) setOffline(false); }, [maxKb, canOff]);
  useEffect(() => { try { cur?.url && (playing ? player.play() : player.pause()); } catch (e) {} }, [playing, cur?.id, player]);
  const seekAudio = t => { try { R.current.cur?.url && player.seekTo(t); } catch (e) {} };
  useEffect(() => {
    if (!cur) return;
    let f = 1;
    if (xfade > 0) f = Math.max(0.05, Math.min(1, pos / xfade + 0.05, (cur.d - pos) / xfade));
    try { player.volume = volume * f; } catch (e) {}
  }, [pos, volume, xfade, cur?.id]);
  // Pantalla de bloqueo y notificación (solo con audio real y versión compilada)
  useEffect(() => { try { if (cur?.url) player.setActiveForLockScreen(true, { title: cur.t, artist: cur.a, albumTitle: albumOf(cur) }); } catch (e) {} }, [cur?.id]);
  useEffect(() => {
    if (!cur || priv) return;
    setRecents(r => [cur.id, ...r.filter(x => x !== cur.id)].slice(0, 30));
    setPc(c => ({ ...c, [cur.id]: (c[cur.id] || 0) + 1 }));
    if (cur.mine && !cur.local) setPlog(l => { const k = dkey(new Date()); return { ...l, [k]: (l[k] || 0) + 1 }; });
  }, [cur?.id]);
  useEffect(() => {
    if (!playing || !cur) return;
    if (!cur.url) {
      // Catálogo de ejemplo (sin audio): tiempo simulado
      const t = setInterval(() => setPos(p => { if (p + 1 >= R.current.cur.d) { next(false); return 0; } return p + 1; }), 1000);
      return () => clearInterval(t);
    }
    let ended = false;
    const t = setInterval(() => {
      let now = 0, len = 0;
      try { now = player.currentTime || 0; len = player.duration || 0; } catch (e) { return; }
      if (len > 0 && now >= len - 0.3) {
        if (ended) return;
        ended = true;
        const { repeat: rp, sleepTrack: stp, queue: ql } = R.current;
        if (!stp && (rp === 'one' || (rp === 'all' && ql.length === 1))) { seekAudio(0); try { player.play(); } catch (e) {} setPos(0); }
        else { next(false); if (R.current.queue.length === 1) seekAudio(0); }
        return;
      }
      ended = false;
      // Corrige la duración con la del archivo real (útil en música importada)
      if (len > 1 && Math.abs(len - R.current.cur.d) > 2) setQueue(q => q.map(x => (x.id === R.current.cur.id ? { ...x, d: Math.round(len) } : x)));
      setPos(now);
    }, 500);
    return () => clearInterval(t);
  }, [playing, cur?.id, player]);

  // Música libre y Deezer para la pantalla de Inicio
  useEffect(() => {
    if (phase !== 'app' || offline) return undefined;
    let on = true;
    (async () => {
      const [jm, fm, ar, dzc] = await Promise.all([jmFetch('', 10), fmFetch('', 6), arFetch('', 6), dzChart()]);
      if (on) setFreeHome({ free: [...jm, ...fm, ...ar], dz: dzc });
    })();
    return () => { on = false; };
  }, [phase, offline]);
  // Deezer: el enlace de la vista previa caduca; se renueva al reproducir
  useEffect(() => {
    if (!cur || !cur.dz) return undefined;
    if (cur.url && Date.now() - (cur.urlAt || 0) < 20 * 60000) return undefined;
    let on = true;
    (async () => { try { const j = await jget('https://api.deezer.com/track/' + cur.did); if (on && j.preview) setQueue(q => q.map(x => (x.id === cur.id ? { ...x, url: j.preview, urlAt: Date.now() } : x))); } catch (e) {} })();
    return () => { on = false; };
  }, [cur?.id]);
  // Archive.org: se busca el MP3 real al reproducir y los álbumes se expanden en pistas
  useEffect(() => {
    if (!cur || !cur.ar || cur.url) return undefined;
    let on = true;
    (async () => {
      const tr = await arResolve(cur);
      if (!on) return;
      if (!tr.length) { toast('No se pudo cargar esta pista de Archive.org'); return; }
      setQueue(q => { const i = q.findIndex(x => x.id === cur.id); return i < 0 ? q : [...q.slice(0, i), ...tr, ...q.slice(i + 1)]; });
    })();
    return () => { on = false; };
  }, [cur?.id]);
  const keepExt = list => setSongs(l => { const add = list.filter(x => x && x.x && !l.some(y => y.id === x.id)); return add.length ? [...l, ...add] : l; });
  const push = (n, p) => setStack(s => [...s, { n, p }]);
  const back = () => setStack(s => s.slice(0, -1));
  const lockUlt = () => { toast('Estreno exclusivo de Premium Ultra'); goPrem(); };
  const play = (list, id, label) => {
    const t = list.find(x => x.id === id);
    if (t && t.ult && !canUlt) return lockUlt();
    const L = canUlt ? list : list.filter(x => !x.ult);
    if (L.some(x => x.x)) keepExt(L.filter(x => x.x));
    setQueue(L); setIdx(L.findIndex(s => s.id === id)); setPos(0); setPlaying(true); if (label) setSrc(label);
  };
  const playShuffle = (list, label) => { const L = canUlt ? list : list.filter(x => !x.ult); if (!L.length) return; setShuffle(true); play(L, L[Math.floor(Math.random() * L.length)].id, label); };
  const addToQueue = s => { if (s.ult && !canUlt) return lockUlt(); if (idx === null) return play([s], s.id, 'Tu cola'); setQueue(qu => [...qu, s]); toast('Añadida a la cola'); };
  const playNext = s => { if (s.ult && !canUlt) return lockUlt(); if (idx === null) return play([s], s.id, 'Tu cola'); setQueue(qu => [...qu.slice(0, idx + 1), s, ...qu.slice(idx + 1)]); toast('Sonará a continuación'); };
  const rmQ = i => { setQueue(qu => qu.filter((_, j) => j !== i)); if (i < idx) setIdx(x => x - 1); };
  const setSleep = min => {
    clearTimeout(sleepRef.current); setSleepTrack(false);
    if (min === 'end') { setSleepEnd(null); setSleepTrack(true); toast('Se detendrá al final de esta canción'); return; }
    if (!min) { setSleepEnd(null); toast('Temporizador desactivado'); return; }
    setSleepEnd(Date.now() + min * 60000);
    sleepRef.current = setTimeout(() => { setPlaying(false); setSleepEnd(null); }, min * 60000);
    toast(`La música se detendrá en ${min} min`);
  };
  const openSheet = s => { if (s.x) keepExt([s]); setSheet(s); };
  const closeSheet = () => setSheet(null);
  const goArtist = a => { setSheet(null); setOpen(false); push('artist', a); };
  const share = async (s, link) => {
    const lk = link || (s.id != null ? `${LINK}song/${s.id}` : '');
    const m = `${s.t} — ${s.a} · escúchala en ZUNZUNIFY${lk ? '\n' + lk : ''}`;
    try { await Share.share({ message: m }); }
    catch (e) { try { await Clipboard.setStringAsync(m); toast('Texto copiado para compartir'); } catch (e2) {} }
  };
  const toggleCollab = id => setPlaylists(pl => pl.map(x => (x.id === id ? { ...x, collab: !x.collab } : x)));
  const sharePl = async id => {
    const pp = playlists.find(x => x.id === id);
    if (!pp) return;
    const cid = pp.cid || Date.now().toString(36) + id.toString(36);
    if (!pp.cid) setPlaylists(pl => pl.map(x => (x.id === id ? { ...x, cid } : x)));
    const lk = `${LINK}playlist?n=${encodeURIComponent(pp.n)}&cid=${cid}&ids=${pp.ids.join(',')}`;
    const m = `${pp.n} — playlist${pp.collab ? ' colaborativa' : ''} en ZUNZUNIFY\n${lk}`;
    try { await Share.share({ message: m }); }
    catch (e) { try { await Clipboard.setStringAsync(lk); toast('Enlace copiado'); } catch (e2) {} }
  };
  const importPl = (n, cid, ids) => {
    const ok = ids.filter(id => songs.some(x => x.id === id));
    const ex = cid ? playlists.find(x => x.cid === cid) : null;
    if (ex) {
      const add = ok.filter(id => !ex.ids.includes(id));
      setPlaylists(pl => pl.map(x => (x.id === ex.id ? { ...x, ids: [...x.ids, ...add] } : x)));
      toast(add.length ? `Playlist actualizada: +${add.length} canciones` : 'Tu playlist ya está al día');
      return push('list', 'upl:' + ex.id);
    }
    const np = { id: Date.now(), n: n || 'Playlist compartida', ids: ok, cid: cid || Date.now().toString(36), collab: true };
    setPlaylists(pl => [...pl, np]); toast('Playlist añadida a tu biblioteca'); push('list', 'upl:' + np.id);
  };
  const openLink = u => {
    const m = String(u || '').trim().match(/^(?:zunzunify|daleplay):\/\/([a-z]+)\/?([^?]*)\??(.*)$/i);
    if (!m) return false;
    const kind = m[1].toLowerCase(); const val = decodeURIComponent(m[2] || '');
    const q = {}; (m[3] || '').split('&').forEach(kv => { const [a, b] = kv.split('='); if (a) q[a] = decodeURIComponent(b || ''); });
    if (kind === 'song') { const t = songs.find(x => String(x.id) === val); if (!t) return false; play([t], t.id, 'Enlace compartido'); return true; }
    if (kind === 'artist') { if (!songs.some(x => x.a === val)) return false; push('artist', val); return true; }
    if (kind === 'album') { push('list', 'alb:' + val); return true; }
    if (kind === 'playlist') { importPl(q.n, q.cid, (q.ids || '').split(',').filter(x => x !== '').map(Number).filter(x => !isNaN(x))); return true; }
    return false;
  };
  const hide = id => { setHidden(h => [...new Set([...h, id])]); toast('Canción oculta. Restáurala en Ajustes'); };
  const togglePin = k => setPinned(p => (p.includes(k) ? p.filter(x => x !== k) : [k, ...p]));
  const clearRecents = () => { setRecents([]); toast('Historial borrado'); };
  const clearDl = () => { setDl([]); toast('Descargas eliminadas'); };
  const clearQ = () => setQueue(qu => qu.slice(0, idx + 1));
  const moveQ = (i, d) => {
    const j = i + d;
    if (j <= idx || j >= queue.length) return;
    setQueue(qu => { const c = [...qu]; [c[i], c[j]] = [c[j], c[i]]; return c; });
  };
  const next = manual => {
    const { queue: ql, idx: i, repeat: r, shuffle: sh, autoplay: ap, avail: av, sleepTrack: stp } = R.current;
    if (!manual && stp) { setPlaying(false); setSleepTrack(false); seekAudio(0); setPos(0); return; }
    if (manual && ql.length === 1) seekAudio(0);
    if (r === 'one' && !manual) return setPos(0);
    if (sh && ql.length > 1) { let n; do { n = Math.floor(Math.random() * ql.length); } while (n === i); setIdx(n); return setPos(0); }
    if (i + 1 >= ql.length) {
      if (r === 'all' || manual) { setIdx(0); setPos(0); return; }
      if (ap) {
        const cs = ql[i]; const fresh = av.filter(s => !s.ult && !ql.some(x => x.id === s.id));
        const same = fresh.filter(s => s.g === cs.g); const pool = same.length ? same : fresh;
        if (pool.length) { setQueue([...ql, pool[Math.floor(Math.random() * pool.length)]]); setIdx(i + 1); setPos(0); return; }
      }
      setPlaying(false); seekAudio(0); setPos(0); return;
    }
    setIdx(i + 1); setPos(0);
  };
  const toggleLike = id => setLikes(l => (l.includes(id) ? l.filter(x => x !== id) : [id, ...l]));
  const startDl = id => { setBusy(b => [...b, id]); setTimeout(() => { setBusy(b => b.filter(x => x !== id)); setDl(d => [...d, id]); }, 1200); };
  const goPrem = () => { setOpen(false); if (plan === 'free') { setStack([]); setTab('prem'); } else setStack([{ n: 'myplan' }]); };
  const needVip = () => { toast('Sube a Oyente para descargar'); goPrem(); };
  const toggleDl = id => {
    if (isDzId(id)) return toast('Deezer es solo para descubrir: las vistas previas no se descargan');
    if (!canDl) return needVip();
    if (dl.includes(id)) setDl(d => d.filter(x => x !== id));
    else if (!busy.includes(id)) startDl(id);
  };
  const dlMany = ids => {
    if (!canDl) return needVip();
    ids.filter(id => !isDzId(id) && !dl.includes(id) && !busy.includes(id)).forEach(startDl);
    toast('Descargando playlist…');
  };
  const activate = (uid, pid, noExp) => {
    const p = PM[pid];
    setUsers(u => u.map(x => (x.id === uid
      ? { ...x, [p.k === 'u' ? 'plan' : 'aplan']: pid, exp: p.cup === 0 || noExp ? x.exp : p.k === 'a' ? (x.exp || Date.now() + 30 * 864e5) : Date.now() + (p.days || 30) * 864e5 }
      : x)));
    if (p.k === 'u') setTab(tb => (tb === 'prem' ? 'home' : tb));
  };
  const decide = (id, ok) => {
    const p = pays.find(x => x.id === id);
    setPays(l => l.map(x => (x.id === id ? { ...x, st: ok ? 'aprobado' : 'rechazado' } : x)));
    if (ok) activate(p.uid, p.plan);
    toast(ok ? 'Pago aprobado, plan activado' : 'Pago rechazado');
  };

  const topNav = stack[stack.length - 1];
  const A = {
    songs, avail, cur, playing, pos, shuffle, repeat, queue, qual, query: q, hist, offline, saver, admin, plan, aplan: me.aplan, me, canDl, maxKb, canOff, adm, loadAdm, avisos, canvas, canUlt,
    users, pays, likes, dl, busy, recents, playlists, following, pc, rt, saved, charts,
    rate: (id, n) => { setRt(r => { const c = { ...r }; if (n) c[id] = n; else delete c[id]; return c; }); toast(n ? 'Valoración guardada' : 'Valoración quitada'); },
    toggleSaved: k => { const on = saved.includes(k); setSaved(l => (on ? l.filter(x => x !== k) : [k, ...l])); toast(on ? 'Quitada de tu biblioteca' : 'Añadida a tu biblioteca'); },
    setQ, setHist, setTab, push, back, premium: goPrem, play, next, toast, toggleLike, toggleDl, dlMany, activate, decide,
    setShuffle, setRepeat, setSaver, setAdmin,
    hidden, pinned, priv, autoplay, volume, seen, sleepTrack, setPriv, setAutoplay, setVolume, hide, togglePin, clearRecents, clearDl, clearQ, moveQ,
    curList: topNav && topNav.n === 'list' && String(topNav.p).startsWith('upl:') ? topNav.p : null,
    unhideAll: () => { setHidden([]); toast('Canciones restauradas'); },
    markSeen: ids => setSeen(s => [...new Set([...s, ...ids])]),
    xfade, setXfade, eq, setEq, openLink, sharePl, toggleCollab,
    setPhoto: uri => setUsers(u => u.map(x => (x.id === me.id ? { ...x, photo: uri } : x))),
    renameMe: n => setUsers(u => u.map(x => (x.id === me.id ? { ...x, name: n } : x))),
    renamePl: (id, n) => setPlaylists(p => p.map(x => (x.id === id ? { ...x, n } : x))),
    rmFromPl: (pid, sid) => setPlaylists(p => p.map(x => (x.id === pid ? { ...x, ids: x.ids.filter(i => i !== sid) } : x))),
    msg, src, sleepEnd, sheet, idx, setOpen, openSheet, closeSheet, goArtist, share, playShuffle, addToQueue, playNext, rmQ, setSleep,
    setOff: v => { if (v && !canOff) { toast('Modo offline: planes de pago'); return goPrem(); } setOffline(v); },
    setQual: k => {
      if (!canDl) { if (k !== 128) { toast('Sube a Oyente para descargar'); goPrem(); } return; } // Gratis: calidad fija
      if (k > maxKb) { toast(k === 320 ? 'Calidad 320 kbps: Ultra, Familiar o Artista' : 'Calidad 256 kbps: Premium o superior'); return goPrem(); }
      setQuality(k); setSaver(false);
    },
    keepExt, freeHome,
    askSong: async (kind, title, artist, did) => {
      if (!isCloud(uid)) { toast('Para pedir canciones, entra con una cuenta de usuario y contraseña'); return false; }
      const r = await admCall('?a=pedir', { kind, title, artist, did });
      if (!r.ok) { toast(upError(r)); return false; }
      toast(r.j && r.j.already ? 'Ya habías pedido esto' : '¡Pedido enviado! Te avisamos cuando esté');
      return true;
    },
    toggle: () => setPlaying(p => !p),
    prev: () => { if (pos > 3 || queue.length === 1) { seekAudio(0); return setPos(0); } setIdx(i => (i - 1 + queue.length) % queue.length); setPos(0); },
    seek: s => { const t = Math.max(0, Math.min(cur.d - 1, s)); seekAudio(t); setPos(t); },
    jump: i => { setIdx(i); setPos(0); setPlaying(true); },
    addPl: (n, sid) => setPlaylists(p => [...p, { id: Date.now(), n: (n || '').trim() || 'Mi playlist', ids: sid != null ? [sid] : [] }]),
    delPl: id => setPlaylists(p => p.filter(x => x.id !== id)),
    addToPl: (pid, sid) => setPlaylists(p => p.map(x => (x.id === pid ? { ...x, ids: x.ids.includes(sid) ? x.ids.filter(i => i !== sid) : [...x.ids, sid] } : x))),
    toggleFollow: a => {
      const add = !following.includes(a);
      setFollowing(f => (f.includes(a) ? f.filter(x => x !== a) : [...f, a]));
      setUsers(l => l.map(u => (u.name === a && u.id !== uid ? { ...u, followers: Math.max(0, (u.followers || 0) + (add ? 1 : -1)) } : u)));
    },
    celOn, badgeTarget, quiet, btDevice, setBtDevice, ssec, setSsec,
    addFollowers: (id, n) => setUsers(l => l.map(u => (u.id === id ? { ...u, followers: (u.followers || 0) + n } : u))),
    addCloud: row => setCloud(l => saveCloud([row, ...l.filter(x => x.id !== row.id)])),
    updateSong: async (id, patch) => {
      const sg = songs.find(x => x.id === id);
      if (!sg || !sg.cloud) { setSongs(l => l.map(x => (x.id === id ? { ...x, ...patch } : x))); return true; }
      const ch = {};
      if ('lyr' in patch) ch.lyrics = patch.lyr || null;
      if ('cv' in patch) {
        if (patch.cv && !sg.canvasUrl) { toast('Esta canción no tiene video de Canvas'); return false; }
        ch.canvas_on = !!patch.cv;
      }
      const r = await upCall('?a=update', { id: sg.sid, ...ch });
      if (!r.ok) { toast(upError(r)); return false; }
      setCloud(l => saveCloud(l.map(x => (x.id === sg.sid ? { ...x, ...ch } : x))));
      return true;
    },
    removeSong: async id => {
      const sg = songs.find(x => x.id === id);
      if (sg && sg.cloud) {
        const r = await upCall('?a=delete', { id: sg.sid });
        if (!r.ok) { toast(upError(r)); return false; }
        setCloud(l => saveCloud(l.filter(x => x.id !== sg.sid)));
      } else setSongs(l => l.filter(x => x.id !== id));
      // Si estaba en la cola, se detiene o se ajusta la posición
      const qi = queue.findIndex(x => x.id === id);
      if (qi >= 0) {
        if (qi === idx) { setPlaying(false); setIdx(null); } else if (qi < idx) setIdx(idx - 1);
        setQueue(q => q.filter(x => x.id !== id));
      }
      return true;
    },
    setCover: uri => setUsers(u => u.map(x => (x.id === me.id ? { ...x, cover: uri } : x))),
    snapFollowers: () => { const k = dkey(new Date()); const v = me.followers || 0; setFlog(f => (f[k] === v ? f : { ...f, [k]: v })); },
    back, plog, flog,
    importLocalMusic: async () => {
      if (!DocumentPicker) { toast('Importar música no está disponible en esta versión de la app'); return; }
      // El permiso de la mediateca es opcional: el selector de archivos del sistema no lo necesita
      try { if (MediaLibrary) await MediaLibrary.requestPermissionsAsync(); } catch (e) {}
      let res;
      try {
        // Acepta cualquier audio: se piden los tipos conocidos y además '*/*' (algunos teléfonos no marcan FLAC, OPUS, OGG, WMA, APE... como audio)
        res = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'application/ogg', 'application/x-flac', 'application/octet-stream', '*/*'], multiple: true, copyToCacheDirectory: false });
      } catch (e) { return; }
      if (!res || res.canceled || !res.assets || !res.assets.length) return;
      const AUDIO_EXT = /\.(mp3|m4a|m4b|aac|adts|wav|wave|flac|ogg|oga|opus|wma|aif|aiff|aifc|caf|amr|awb|3gp|3ga|mka|weba|webm|mp2|mp4|mid|midi|ac3|eac3|dts|ape|wv|alac|m4r|ra|spx|tta|dsf|dff|gsm)$/i;
      const added = [];
      let skipped = 0;
      for (const f of res.assets) {
        const raw = f.name || '';
        const isAudio = (f.mimeType || '').startsWith('audio/') || AUDIO_EXT.test(raw);
        if (!isAudio) { skipped++; continue; }
        const name = raw.replace(/\.[^.]+$/, '');
        const parts = name.split(' - ');
        const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : name;
        const artist = parts.length > 1 ? parts[0].trim() : 'Artista desconocido';
        if (!songs.some(s => s.url === f.uri)) {
          added.push({ id: Date.now() + Math.random(), t: title, a: artist, g: guessG(name), d: 180, c: C.p2, url: f.uri, mine: true, local: true });
        }
      }
      if (added.length) { setSongs(l => [...l, ...added]); toast(`${added.length} canción${added.length > 1 ? 'es' : ''} importada${added.length > 1 ? 's' : ''}`); }
      else toast(skipped ? 'Ese archivo no es de audio' : 'Esas canciones ya están en tu biblioteca');
    },
    btDevice, setBtDevice,
    syncPlan,
    submitPay: d => setPays(p => [{ id: Date.now(), uid: me.id, st: 'pendiente', date: new Date().toLocaleDateString('es'), ...d }, ...p]),
    logout: () => { loaded.current = null; setPlaying(false); setIdx(null); setQueue(S); setOpen(false); setStack([]); setTab('home'); setAdmin(false); setAvisos([]); AsyncStorage.multiRemove([AVKEY, REQKEY]).catch(() => {}); setCelOn(false); applyData({}); if (SBT.a) sb('/auth/v1/logout?scope=local', { method: 'POST' }); sbClear(); AsyncStorage.removeItem(PKCEKEY).catch(() => {}); setAuthNotice(''); setUid(null); setKeep(false); setPhase('login'); },
  };

  expireRef.current = () => { A.logout(); setAuthNotice('Tu sesión venció. Entra de nuevo'); };

  if (phase === 'splash') return <><StatusBar style="light" /><Splash /></>;
  if (phase === 'login') {
    return (
      <>
        <StatusBar style="light" />
        <Col><Login auth={auth} notice={authNotice} clearNotice={() => setAuthNotice('')} /></Col>
      </>
    );
  }

  const top = stack[stack.length - 1];
  const titles = { plans: 'Planes', pay: 'Pagar plan', artistPanel: 'Panel de Artista', admin: 'Panel Admin', settings: 'Ajustes y privacidad', myplan: 'Mis planes', news: 'Novedades', themes: 'Temas', history: 'Historial', charts: 'Mixes y rankings', wrapped: 'Tu resumen', eq: 'Ecualizador' };
  const wide = top && (top.n === 'list' || top.n === 'artist' || top.n === 'profile');
  return (
    <Ctx.Provider value={A}>
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center' }}>
      <View style={[st.fill, { backgroundColor: C.bg, width: '100%', maxWidth: MAXW }]}>
        <SceneTarget>
        <SkinBackdrop />
        <StatusBar style="light" />
        {top ? (
          <View style={st.fill}>
            {!wide && top.n !== 'artistPanel' && <Head t={titles[top.n]} onBack={back} />}
            {top.n === 'artist' && <ArtistPage p={top.p} />}
            {top.n === 'list' && <ListPage key={top.p} k={top.p} />}
            {top.n === 'charts' && <Charts g={top.p} />}
            {top.n === 'profile' && <Profile />}
            {top.n === 'plans' && <Plans />}
            {top.n === 'pay' && <Pay p={top.p} />}
            {top.n === 'artistPanel' && <ArtistStudio />}
            {top.n === 'admin' && <Admin />}
            {top.n === 'settings' && <Settings />}
            {top.n === 'myplan' && <MyPlan />}
            {top.n === 'news' && <News />}
            {top.n === 'themes' && <Themes />}
            {top.n === 'history' && <History />}
            {top.n === 'wrapped' && <Wrapped />}
            {top.n === 'eq' && <Equalizer />}
            {wide && <BackBtn onPress={back} />}
          </View>
        ) : tab === 'home' ? <Home />
          : tab === 'search' ? <Search />
          : tab === 'lib' ? <Library />
          : tab === 'me' ? <Profile />
          : plan === 'free' ? <Plans tab /> : <Home />}
        </SceneTarget>

        <G colors={['rgba(0,0,0,0)', C.fade, C.fade]} locations={[0, 0.3, 1]} style={st.bottom}>
          {cur && (
            <T onPress={() => setOpen(true)} activeOpacity={0.88} style={{ marginHorizontal: 8, marginTop: 6 }}>
              <G colors={C.skin !== 'none' && C.blur ? ['rgba(0,0,0,0)', 'rgba(0,0,0,0)'] : [cur.c + 'EE', C.card + 'FF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[st.mini, { borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', elevation: 8, shadowColor: cur.c, shadowOpacity: 0.5, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }, C.skin !== 'none' && C.blur ? { overflow: 'hidden' } : null]}>
                {C.skin !== 'none' && C.blur ? <><GBlur scene /><G pointerEvents="none" colors={[cur.c + '66', C.card + '66']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} /></> : null}
                <Cover img={cur.img} c={cur.c} size={46} r={8} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text numberOfLines={1} style={{ color: C.w, fontWeight: '800', fontSize: 14 }}>{cur.t}</Text>
                  <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12, marginTop: 1 }}>{cur.a}</Text>
                </View>
                <LikeBtn on={likes.includes(cur.id)} onPress={() => toggleLike(cur.id)} size={22} />
                <T onPress={A.prev} style={{ padding: 6 }}>
                  <I name="play-skip-back" size={20} color="rgba(255,255,255,0.8)" />
                </T>
                <T onPress={A.toggle} activeOpacity={0.85} style={{ marginHorizontal: 4 }}>
                  <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' }}>
                    <I name={playing ? 'pause' : 'play'} size={20} color={C.bg} style={playing ? null : { marginLeft: 2 }} />
                  </G>
                </T>
                <T onPress={() => A.next(true)} style={{ padding: 6 }}>
                  <I name="play-skip-forward" size={20} color="rgba(255,255,255,0.85)" />
                </T>
                {/* Barra de progreso fina en la base del mini player */}
                <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.18)', borderBottomLeftRadius: 16, borderBottomRightRadius: 16, overflow: 'hidden' }}>
                  <G colors={GR} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 3, width: `${Math.min(100, (pos / cur.d) * 100)}%` }} />
                </View>
              </G>
            </T>
          )}

          {top && top.n === 'artistPanel' ? <StudioNav /> : (
          <GView scene style={st.tabs}>
            {[['home', 'Inicio', 'home'], ['search', 'Buscar', 'search'], ['lib', 'Biblioteca', 'library'], ['prem', 'Hazte Premium', null]].filter(([k]) => k !== 'prem' || plan === 'free').map(([k, l, ic]) => {
              const on = tab === k && !top;
              return (
                <T key={k} onPress={() => { setStack([]); setTab(k); }} style={{ alignItems: 'center', flex: 1, paddingVertical: 5 }}>
                  {on
                    ? <G colors={[C.p1 + '40', C.pu + '40']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 60, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.p1 + '55' }}><TabIcon k={k} on size={24} /></G>
                    : <View style={{ width: 60, height: 32, alignItems: 'center', justifyContent: 'center' }}>{k === 'prem' ? <PremLogo size={26} on={on} /> : <TabIcon k={k} on={on} size={24} />}</View>}
                  <Text numberOfLines={1} style={{ color: k === 'prem' ? C.p1 : on ? C.p1 : C.g, fontSize: k === 'prem' ? 10 : 11, fontWeight: k === 'prem' ? '800' : '600', letterSpacing: k === 'prem' ? 0.3 : 0 }}>{l}</Text>
                </T>
              );
            })}
          </GView>
          )}
        </G>

        {open && cur && <Full close={() => setOpen(false)} />}
        <Sheet show={!open} />
        {msg && <View style={st.toast}><Text style={{ color: C.bg, fontWeight: '700' }}>{msg}</Text></View>}
        {celOn && <VerifiedCelebration target={badgeTarget} onDone={endCel} />}
      </View>
      </View>
    </Ctx.Provider>
  );
}


const mkSt = () => StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.fill },
  logoTxt: { color: C.w, fontSize: 26, fontWeight: '800', letterSpacing: 5, marginTop: 14 },
  btn: { height: 54, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  btnTxt: { color: C.bg, fontWeight: '800', fontSize: 16 },
  input: { backgroundColor: C.skin === 'none' ? 'rgba(255,255,255,0.07)' : C.glass, borderRadius: 18, paddingHorizontal: 16, height: 54, color: C.w, fontSize: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 12 },
  h: { color: C.w, fontSize: 20, fontWeight: '800', paddingHorizontal: 20, marginTop: 24, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  chip: { backgroundColor: C.card, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  card: { backgroundColor: C.glass, borderRadius: 22, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.glassBd, ...(C.skin !== 'none' ? { borderTopColor: 'rgba(255,255,255,0.42)' } : null) },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'transparent', paddingTop: 18 },
  ad: { backgroundColor: C.p1, paddingVertical: 8, alignItems: 'center' },
  tabs: { flexDirection: 'row', marginHorizontal: 14, marginTop: 8, marginBottom: BOT, paddingVertical: 4, backgroundColor: C.bar, borderRadius: 30, borderWidth: 1, borderColor: C.glassBd, ...(C.skin !== 'none' ? { borderTopColor: 'rgba(255,255,255,0.42)' } : null), shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 14 },
  big: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  panel: { flex: 1, backgroundColor: C.card, borderRadius: 18, padding: 14, marginVertical: 8 },
  toast: { position: 'absolute', top: TOP, alignSelf: 'center', backgroundColor: C.p1, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20 },
  wrap: { borderRadius: 20, padding: 20, marginBottom: 12, borderWidth: 1, borderColor: `rgba(${C.rgb},0.15)` },
  wrapL: { color: C.g, fontSize: 11, fontWeight: '700', letterSpacing: 1.5 },
  wrapB: { color: '#fff', fontSize: 34, fontWeight: '800', marginVertical: 6 },
  eyebrow: { color: C.p1, fontSize: 11, fontWeight: '800', letterSpacing: 1.8 },
  plan: { backgroundColor: C.glass, borderRadius: 24, padding: 18, marginBottom: 14, borderWidth: 1, borderColor: C.glassBd, ...(C.skin !== 'none' ? { borderTopColor: 'rgba(255,255,255,0.42)' } : null) },
  badge: { alignSelf: 'flex-start', backgroundColor: C.p1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3, marginBottom: 10 },
  hero: { borderRadius: 24, paddingVertical: 28, paddingHorizontal: 22, alignItems: 'center', marginBottom: 16, borderWidth: 1, borderColor: `rgba(${C.rgb},0.2)` },
  resumen: { flexDirection: 'row', alignItems: 'center', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: `rgba(${C.rgb},0.22)` },
  resIc: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.p1, alignItems: 'center', justifyContent: 'center' },
  tile: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.skin === 'none' ? 'rgba(255,255,255,0.08)' : C.glass, borderRadius: 14, height: 58, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)' },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 30, borderWidth: 1, borderBottomWidth: 0, borderColor: C.glassBd },
  big2: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  pill: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 22, paddingHorizontal: 18, paddingVertical: 9 },
  mini: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, padding: 7, paddingBottom: 9 },
  glow: { shadowColor: C.p1, shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 7 },
});
let st = mkSt();
const relayout = () => { SW = Math.min(Dimensions.get('window').width, MAXW); calcInsets(); st = mkSt(); };
const Col = ({ children }) => <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center' }}><View style={{ flex: 1, width: '100%', maxWidth: MAXW }}>{children}</View></View>;

// Imágenes del zunzún (WebP en base64): cuerpo y dos alas por separado para poder animarlas
const PIMG = 'data:image/webp;base64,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'; // zunzún cian/morado del botón Hazte Premium
const ZIMG = {
  body: 'data:image/webp;base64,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',
  wf: 'data:image/webp;base64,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',
  wb: 'data:image/webp;base64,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',
};
const DING = 'data:audio/wav;base64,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'; // ding corto de la insignia

// Si algo falla al dibujar la app, en vez de pantalla en blanco se muestra el error
class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { e: null }; }
  static getDerivedStateFromError(e) { return { e }; }
  render() {
    if (this.state.e) {
      const e = this.state.e;
      return (
        <ScrollView style={{ flex: 1, backgroundColor: '#07181F' }} contentContainerStyle={{ padding: 24, paddingTop: 70 }}>
          <Text style={{ color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginBottom: 12 }}>Algo falló al abrir Zunzunify</Text>
          <Text selectable style={{ color: '#FF9A9A', fontSize: 13, lineHeight: 19 }}>{String((e && (e.stack || e.message)) || e).slice(0, 1800)}</Text>
        </ScrollView>
      );
    }
    return this.props.children;
  }
}
export default function App() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force(x => x + 1);
    langSubs.add(f);
    AsyncStorage.getItem(BLURKEY).then(v => { const n = Number(v); if (v != null && n >= 0 && n <= 3 && n !== BLURLVL) { BLURLVL = n; f(); } }).catch(() => {});
    AsyncStorage.getItem(SKINKEY).then(v => { if (v && SKIN_LIST.some(t => t.k === v) && v !== SKIN) { SKIN = v; f(); } }).catch(() => {});
    AsyncStorage.getItem(LANGKEY).then(v => { if ((v === 'en' || v === 'es') && v !== LANG) { LANG = v; f(); } }).catch(() => {});
    const sub = Dimensions.addEventListener('change', () => { relayout(); f(); });
    return () => { langSubs.delete(f); if (sub && sub.remove) sub.remove(); };
  }, []);
  return <Boundary><AppMain /></Boundary>;
}
