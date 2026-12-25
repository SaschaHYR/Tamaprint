import './style.css';
import { SprintRayApp, SprintRayAppError, type PrintResult, type SessionContext, type SessionFile } from '@sprintray/apps-sdk';
import { parseStl } from './stl/parser.js';
import { analyzeMesh, type MeshAnalysis } from './stl/analyze.js';
import { initViewer, type ViewerHandle } from './viewer/viewer.js';
import { setState as setMascot, greet, startScan, eatFile, refuseFile, askType, evolve as mascotEvolve } from './mascot/mascot.js';
import { t, toggleLang, getLang } from './i18n/index.js';
import { parsePly } from './parsers/ply.js';
import { parseObj } from './parsers/obj.js';
import { parseDicomFile, sortSeries, renderSliceToCanvas, type DicomSlice } from './parsers/dicom.js';
import { IMPLANTS, type ImplantSpec } from './planning/implant-library.js';
import { attachImplantControls, type ImplantSceneHandle } from './planning/implant-scene.js';
import { generateGuideStl } from './planning/guide-generator.js';
import * as THREE from 'three';

// ── DOM helpers ─────────────────────────────────────────────────────────────
const $  = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const btn = (id: string) => $<HTMLButtonElement>(id);
const show = (...ids: string[]) => ids.forEach(id => $(id).classList.remove('hidden'));
const hide = (...ids: string[]) => ids.forEach(id => $(id).classList.add('hidden'));
function status(text: string, tone: 'muted' | 'ok' | 'bad' | 'warn' = 'muted') {
  const el = $('status');
  el.textContent = text;
  el.className = tone;
}
const errorCode = (e: unknown) => (e instanceof SprintRayAppError ? e.code : undefined);
const sessionEnded = (e: unknown) => errorCode(e) === 'session_ended';
const appError = (what: string, e: unknown) =>
  sessionEnded(e) ? t('status.session_ended') : t('status.error', { msg: e instanceof Error ? e.message : String(e) });

// ── App state ────────────────────────────────────────────────────────────────
let app: SprintRayApp;
let session: SessionContext | undefined;
let selectedFile: SessionFile | null = null;
let localFileBytes: ArrayBuffer | null = null;
let localFileName: string | null = null;
let meshAnalysis: MeshAnalysis | null = null;
let resultFileId: string | null = null;
let paid = false;
let isFree: boolean | null = null;
let viewerHandle: ViewerHandle | null = null;
let implantScene: ImplantSceneHandle | null = null;

// DICOM state
let dicomSlices: DicomSlice[] = [];
let currentSliceIdx = 0;

// ── Populate implant selector ────────────────────────────────────────────────
function populateImplantSelect() {
  const sel = $<HTMLSelectElement>('implant-select');
  IMPLANTS.forEach((imp, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = imp.label;
    sel.append(opt);
  });
}
populateImplantSelect();

// ── i18n ─────────────────────────────────────────────────────────────────────
function applyI18n() {
  btn('lang-toggle').textContent = getLang().toUpperCase();
  document.documentElement.lang = getLang();
}

btn('lang-toggle').addEventListener('click', () => {
  toggleLang();
  applyI18n();
});

// ── Cost calculator ──────────────────────────────────────────────────────────
function updateCost() {
  if (!meshAnalysis) return;
  const volumeCm3 = meshAnalysis.volumeMm3 / 1000;
  const density = parseFloat($<HTMLInputElement>('density').value) || 1.1;
  const pricePerGram = parseFloat($<HTMLInputElement>('price-per-gram').value) || 0.80;
  const cost = volumeCm3 * density * pricePerGram;
  $('cost-result').textContent = `≈ ${cost.toFixed(2)} €`;
}
$('density').addEventListener('input', updateCost);
$('price-per-gram').addEventListener('input', updateCost);

// ── Local file import ─────────────────────────────────────────────────────────
function handleLocalFile(file: File) {
  const name = file.name.toLowerCase();
  if (!name.endsWith('.stl') && !name.endsWith('.ply') && !name.endsWith('.obj')) {
    $('local-status').textContent = 'Format non supporté — STL, PLY ou OBJ requis';
    $('local-status').className = 'card-label text-bad';
    show('local-status');
    return;
  }
  file.arrayBuffer().then(buf => {
    localFileBytes = buf;
    localFileName = file.name;
    selectedFile = null;
    document.querySelectorAll<HTMLInputElement>('input[name="stlfile"]').forEach(r => r.checked = false);
    $('local-status').textContent = `${file.name} (${(file.size / 1024).toFixed(0)} ko)`;
    $('local-status').className = 'card-label text-ok';
    show('local-status', 'analyse-card');
    btn('run').disabled = false;
  });
}

$<HTMLInputElement>('local-input').addEventListener('change', e => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) handleLocalFile(f);
});

const dropZone = $('drop-zone');
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const f = e.dataTransfer?.files[0];
  if (f) handleLocalFile(f);
});

// ── DICOM import ──────────────────────────────────────────────────────────────
$<HTMLInputElement>('dicom-input').addEventListener('change', async (e) => {
  const files = (e.target as HTMLInputElement).files;
  if (!files || !files.length) return;

  $('dicom-status').textContent = `Chargement ${files.length} fichier(s)…`;
  dicomSlices = [];

  for (const file of Array.from(files)) {
    try {
      const buf = await file.arrayBuffer();
      const slice = parseDicomFile(buf);
      dicomSlices.push(slice);
    } catch {
      // skip non-DICOM files silently
    }
  }

  if (!dicomSlices.length) {
    $('dicom-status').textContent = 'Aucun fichier DICOM valide';
    $('dicom-status').className = 'card-label text-bad';
    return;
  }

  const series = sortSeries(dicomSlices);
  dicomSlices = series.axial;

  $('dicom-status').textContent = `${dicomSlices.length} coupe(s) chargée(s)`;
  $('dicom-status').className = 'card-label text-ok';

  const sliceRange = $<HTMLInputElement>('slice-axial');
  sliceRange.max = String(dicomSlices.length - 1);
  sliceRange.value = '0';
  currentSliceIdx = 0;

  show('dicom-viewers');
  renderCurrentSlice();
});

$<HTMLInputElement>('slice-axial').addEventListener('input', (e) => {
  currentSliceIdx = parseInt((e.target as HTMLInputElement).value);
  renderCurrentSlice();
});

function renderCurrentSlice() {
  if (!dicomSlices.length) return;
  const slice = dicomSlices[currentSliceIdx];
  renderSliceToCanvas(slice, $<HTMLCanvasElement>('dicom-axial'));
}

// ── Implant controls ──────────────────────────────────────────────────────────
let selectedImplantId: string | null = null;

function renderImplantList() {
  if (!implantScene) return;
  const placements = implantScene.getPlacements();
  const list = $('implant-list');
  list.innerHTML = '';

  if (placements.length === 0) {
    hide('implant-list-wrap', 'guide-section');
    return;
  }

  show('implant-list-wrap', 'guide-section');

  for (const p of placements) {
    const li = document.createElement('li');
    li.className = `implant-item${p.id === selectedImplantId ? ' selected' : ''}`;
    li.dataset['id'] = p.id;

    const lbl = document.createElement('span');
    lbl.className = 'implant-item-label';
    lbl.textContent = p.implant.label;

    const rmBtn = document.createElement('button');
    rmBtn.className = 'implant-remove';
    rmBtn.textContent = '×';
    rmBtn.setAttribute('aria-label', 'Supprimer');
    rmBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      implantScene!.removeImplant(p.id);
      if (selectedImplantId === p.id) selectedImplantId = null;
      renderImplantList();
    });

    li.addEventListener('click', () => {
      selectedImplantId = p.id;
      implantScene!.selectImplant(p.id);
      renderImplantList();
    });

    li.append(lbl, rmBtn);
    list.append(li);
  }
}

btn('add-implant').addEventListener('click', () => {
  if (!implantScene || !viewerHandle) return;
  const idx = parseInt($<HTMLSelectElement>('implant-select').value);
  const spec: ImplantSpec = IMPLANTS[idx];
  const pos = viewerHandle.meshCenter.clone().add(new THREE.Vector3(
    (Math.random() - 0.5) * 10,
    0,
    (Math.random() - 0.5) * 10
  ));
  const placement = implantScene.addImplant(spec, pos);
  selectedImplantId = placement.id;
  renderImplantList();
});

btn('mode-translate').addEventListener('click', () => {
  implantScene?.setMode('translate');
  btn('mode-translate').classList.add('mode-active');
  btn('mode-rotate').classList.remove('mode-active');
});

btn('mode-rotate').addEventListener('click', () => {
  implantScene?.setMode('rotate');
  btn('mode-rotate').classList.add('mode-active');
  btn('mode-translate').classList.remove('mode-active');
});

// ── Guide generation ──────────────────────────────────────────────────────────
btn('generate-guide').addEventListener('click', async () => {
  if (!implantScene) return;
  const placements = implantScene.getPlacements();
  if (!placements.length) return;

  btn('generate-guide').disabled = true;
  const guideStatus = $('guide-status');
  guideStatus.textContent = 'Génération en cours…';
  guideStatus.className = 'card-label';

  try {
    status('Génération guide STL…');
    const stlBuffer = await generateGuideStl(placements);

    guideStatus.textContent = `Guide généré (${(stlBuffer.byteLength / 1024).toFixed(0)} ko)`;
    guideStatus.className = 'card-label text-ok';
    status('Upload guide…');

    const result = await app.uploadFile(
      new Blob([stlBuffer], { type: 'model/stl' }),
      'guide-chirurgical.stl',
      { applianceType: 'surgical_guide' }
    );
    resultFileId = result.id;
    isFree = result.isLocked === false;

    status(isFree ? 'Guide prêt — terminer' : 'Guide prêt — procéder au paiement');
    btn('complete').disabled = false;
    btn('complete').textContent = isFree ? 'TERMINER' : 'PAYER ET TERMINER';
    show('complete-card');

  } catch (e) {
    guideStatus.textContent = `Erreur: ${e instanceof Error ? e.message : String(e)}`;
    guideStatus.className = 'card-label text-bad';
    status(appError('guide', e), 'bad');
  } finally {
    btn('generate-guide').disabled = false;
  }
});

// ── Main connect ─────────────────────────────────────────────────────────────
async function main() {
  applyI18n();
  status('Connexion…');

  try {
    app = await SprintRayApp.connect();
  } catch (e) {
    status(appError('connect', e), 'bad');
    return;
  }

  show('local-card');
  app.autoResize();
  app.onSignInRequired(() => askToSignIn(t('signin.expired')));
  app.onCheckoutResult(onCheckoutResult);

  try {
    await loadSession();
    greet(t);
  } catch (e) {
    if (errorCode(e) === 'sign_in_required') askToSignIn();
    else status(appError('session', e), 'bad');
  }
}

// ── Sign-in ───────────────────────────────────────────────────────────────────
function askToSignIn(why = t('signin.why')) {
  $('signin-why').textContent = why;
  show('signin-card');
  status('');
}

btn('signin').addEventListener('click', async () => {
  btn('signin').disabled = true;
  try {
    await app.signIn();
    hide('signin-card');
    if (app.missingScopes.length) app.toast('warning', `Missing scopes: ${app.missingScopes.join(', ')}`);
    if (session) status('', 'ok');
    else await loadSession();
  } catch (e) {
    const c = errorCode(e);
    askToSignIn(
      c === 'popup_blocked'    ? t('signin.popup_blocked') :
      c === 'sign_in_cancelled'? t('signin.cancelled') :
      appError('sign-in', e)
    );
  } finally {
    btn('signin').disabled = false;
  }
});

// ── Load session ──────────────────────────────────────────────────────────────
async function loadSession() {
  session = await app.getSession();
  const files = session.files.filter(f => {
    const n = f.name.toLowerCase();
    return n.endsWith('.stl') || n.endsWith('.ply') || n.endsWith('.obj')
      || f.type === 'stl' || f.type === '.stl';
  });

  const list = $('files');
  list.innerHTML = '';

  if (!files.length) {
    const li = document.createElement('li');
    li.textContent = t('files.none');
    li.className = 'text-bad';
    list.append(li);
    show('files-card');
    return;
  }

  for (const f of files) {
    const radio = document.createElement('input');
    radio.type = 'radio'; radio.name = 'stlfile'; radio.value = f.id;
    radio.addEventListener('change', () => selectFile(f));
    const label = document.createElement('label');
    label.append(radio, ` ${f.name}`);
    const li = document.createElement('li');
    li.append(label);
    list.append(li);
  }

  if (files.length === 1) {
    (list.querySelector('input') as HTMLInputElement).checked = true;
    selectFile(files[0]);
  }

  show('files-card', 'analyse-card');

  if (session.completion?.paid) {
    paid = true;
    status('', 'ok');
  }
}

function selectFile(f: SessionFile) {
  selectedFile = f;
  localFileBytes = null;
  localFileName = null;
  $('local-status').textContent = '';
  $('local-status').className = 'card-label hidden';
  btn('run').disabled = false;
  show('analyse-card');
}

// ── Parse mesh by extension ───────────────────────────────────────────────────
function parseMesh(bytes: ArrayBuffer, name: string) {
  const n = name.toLowerCase();
  if (n.endsWith('.ply')) return parsePly(bytes);
  if (n.endsWith('.obj')) return parseObj(bytes);
  return parseStl(bytes);
}

// ── Analyse ───────────────────────────────────────────────────────────────────
btn('run').addEventListener('click', async () => {
  if (!selectedFile && !localFileBytes) return;
  btn('run').disabled = true;

  try {
    startScan(t);
    status('Analyse…');

    const bytes = localFileBytes ?? await (await app.downloadFile(selectedFile!.id)).arrayBuffer();
    const name = localFileName ?? selectedFile!.name;
    const parsed = parseMesh(bytes, name);
    meshAnalysis = analyzeMesh(parsed);

    // Dispose previous viewer + implant scene
    if (implantScene) { implantScene.dispose(); implantScene = null; }
    if (viewerHandle) { viewerHandle.dispose(); viewerHandle = null; }

    show('viewer-card');
    const canvas = $<HTMLCanvasElement>('viewer-canvas');
    viewerHandle = initViewer(canvas, parsed, meshAnalysis);

    // Attach implant controls to same scene
    implantScene = attachImplantControls(
      viewerHandle.camera,
      viewerHandle.scene,
      viewerHandle.renderer,
      viewerHandle.orbitControls,
      (id) => { selectedImplantId = id; renderImplantList(); }
    );

    // Mesh stats
    const { triangleCount, dimensions, volumeMm3, isolatedFragments, edges } = meshAnalysis;
    $('mesh-stats').innerHTML = [
      `<span class="stat-label">Triangles</span><span class="stat-value">${triangleCount.toLocaleString()}</span>`,
      `<span class="stat-label">Dimensions mm</span><span class="stat-value">${dimensions.map(d => d.toFixed(1)).join(' × ')}</span>`,
      `<span class="stat-label">Volume mm³</span><span class="stat-value">${volumeMm3.toFixed(0)}</span>`,
      `<span class="stat-label">Fragments</span><span class="stat-value">${isolatedFragments}</span>`,
      `<span class="stat-label">Open edges</span><span class="stat-value ${edges.openEdgeCount > 0 ? 'text-bad' : 'text-ok'}">${edges.openEdgeCount}</span>`,
      `<span class="stat-label">Non-manifold</span><span class="stat-value ${edges.nonManifoldEdgeCount > 0 ? 'text-bad' : 'text-ok'}">${edges.nonManifoldEdgeCount}</span>`,
    ].join('');

    showVerdict(meshAnalysis);

  } catch (e) {
    status(appError('analyse', e), 'bad');
    btn('run').disabled = sessionEnded(e);
    setMascot('idle');
  }
});

// ── Verdict ───────────────────────────────────────────────────────────────────
function showVerdict(analysis: MeshAnalysis) {
  hide('doubt-wrap');
  show('verdict-card', 'type-wrap', 'planning-card');

  const vm = $('verdict-msg');
  const { verdict, triangleCount, isolatedFragments, edges } = analysis;

  if (verdict === 'healthy') {
    vm.className = 'ok';
    vm.textContent = `Mesh fermé — ${triangleCount.toLocaleString()} triangles, ${isolatedFragments} fragment(s)`;
    eatFile(t);
    show('cost-card');
    updateCost();
    btn('complete').disabled = false;
    btn('complete').textContent = 'TERMINER';
    show('complete-card');

  } else if (verdict === 'open') {
    vm.className = 'bad';
    vm.textContent = `${edges.openEdgeCount} arête(s) ouverte(s) — mesh non fermé`;
    refuseFile(t);
    hide('cost-card', 'complete-card', 'type-wrap');

  } else {
    vm.className = 'warn';
    vm.textContent = `${edges.openEdgeCount} arête(s) suspecte(s) — ambiguë`;
    askType(t);
    hide('type-wrap');
    show('doubt-wrap');
  }

  status('');
}

// Doubt resolution buttons
document.querySelectorAll<HTMLButtonElement>('[data-answer]').forEach(el => {
  el.addEventListener('click', () => {
    const answer = el.dataset['answer'];
    hide('doubt-wrap');
    if (answer === 'scan') {
      $('verdict-msg').textContent = 'Scan anatomique — refusé pour impression';
      $('verdict-msg').className = 'bad';
      refuseFile(t);
      hide('cost-card', 'complete-card', 'type-wrap');
    } else {
      eatFile(t);
      show('type-wrap', 'cost-card', 'complete-card');
      updateCost();
      btn('complete').disabled = false;
      btn('complete').textContent = 'TERMINER';
    }
  });
});

// ── Complete (non-guide flow) ─────────────────────────────────────────────────
btn('complete').addEventListener('click', async () => {
  if (resultFileId) {
    // Guide already uploaded — just complete
    try {
      await app.complete([resultFileId], isFree ? undefined : { openCheckout: true });
    } catch (e) {
      status(appError('complete', e), 'bad');
    }
    return;
  }

  if ((!selectedFile && !localFileBytes) || !meshAnalysis) return;
  btn('complete').disabled = true;

  try {
    const bytes = localFileBytes ?? await (await app.downloadFile(selectedFile!.id)).arrayBuffer();
    const applianceType = $<HTMLSelectElement>('appliance-type').value;
    const baseName = (localFileName ?? selectedFile!.name).replace(/\.[^.]+$/, '');

    status('Upload…');
    const result = await app.uploadFile(
      new Blob([bytes], { type: 'model/stl' }),
      `${baseName}-tamagolyser.stl`,
      { applianceType: applianceType as Parameters<typeof app.uploadFile>[2] extends { applianceType?: infer A } ? A : never }
    );
    resultFileId = result.id;
    isFree = result.isLocked === false;

    status(isFree ? 'Terminé' : 'En attente de paiement');
    await app.complete([result.id], isFree ? undefined : { openCheckout: true });

  } catch (e) {
    status(appError('complete', e), 'bad');
    btn('complete').disabled = sessionEnded(e);
  }
});

// ── Checkout result ───────────────────────────────────────────────────────────
function onCheckoutResult(r: { status: 'paid' | 'cancelled' }) {
  if (r.status === 'cancelled') {
    status('Paiement annulé', 'bad');
    btn('complete').disabled = false;
    return;
  }
  paid = true;
  status('', 'ok');
  if (resultFileId) {
    show('print-card');
    btn('print').disabled = false;
  }
}

// ── Print ─────────────────────────────────────────────────────────────────────
const PRINT_ERRORS: Record<string, string> = {
  output_locked: 'print.error.output_locked',
  output_not_in_session: 'print.error.output_not_in_session',
  print_not_allowed: 'print.error.print_not_allowed',
  session_ended: 'print.error.session_ended',
  timeout: 'print.error.timeout',
  print_failed: 'print.error.print_failed',
};

function printLine(r: PrintResult): [string, string] {
  if (r.status === 'queued') return [t('print.queued', { ref: r.printJobRef ?? '?' }), 'ok'];
  if (r.status === 'cancelled') return [t('print.cancelled'), 'muted'];
  const c = r.error?.code ?? 'print_failed';
  return [`${t('print.error.print_failed')} (${t(PRINT_ERRORS[c] ?? 'print.error.print_failed')})`, 'bad'];
}

btn('print').addEventListener('click', async () => {
  if (!resultFileId) return;
  btn('print').disabled = true;
  const lineEl = $('print-result');
  lineEl.textContent = t('print.waiting');
  lineEl.className = 'muted';

  try {
    const r = await app.requestPrint(resultFileId);
    const [text, tone] = printLine(r);
    lineEl.textContent = text;
    lineEl.className = tone;
    if (r.status !== 'queued') btn('print').disabled = false;
  } catch (e) {
    lineEl.textContent = appError('print', e);
    lineEl.className = 'bad';
    btn('print').disabled = sessionEnded(e);
  }
});

// ── Boot ──────────────────────────────────────────────────────────────────────
main();
