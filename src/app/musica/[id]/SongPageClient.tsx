'use client';

import { use, useState, useEffect, useCallback, useRef, type CSSProperties } from 'react';
import { useSession } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import { liturgicalTagLabels } from '@/data/mock-songs';
import ChordBlockView, { ChordToolbar, CHORD_COLORS, MAX_CAPO, transposeKey } from '@/components/ChordBlockView';
import BlockEditor from '@/components/BlockEditor';
import { useWakeLock } from '@/hooks/useWakeLock';
import { TIME_SIGNATURES } from '@/components/Metronome';
import ChordDiagram from '@/components/ChordDiagram';
import DrumView from '@/components/DrumView';
import type { MasterSong, ViewMode, FontSizePreset, LiturgicalTag, SongNature, Playlist, ChordBlock } from '@/types';
import {
  ArrowLeft,
  ExternalLink,
  Tag,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  PlayCircle,
  Music2,
  MonitorSmartphone,
  Loader2,
  Plus,
  Pencil,
  X,
  Check,
  ListMusic,
  Trash2,
  Clock,
  LayoutList,
  Lightbulb,
  CheckCircle2,
  Circle,
  Play,
  Pause,
  Gauge,
  Lock,
  Archive,
  ArchiveRestore,
  Minimize2,
} from 'lucide-react';
import Link from 'next/link';

const LITURGICAL_OPTIONS: { value: LiturgicalTag; label: string }[] = [
  { value: 'introducao', label: 'Introdução' },
  { value: 'exaltacao', label: 'Exaltação' },
  { value: 'adoracao', label: 'Adoração' },
  { value: 'intercessao', label: 'Intercessão' },
  { value: 'perdao', label: 'Perdão' },
  { value: 'ceia', label: 'Ceia' },
  { value: 'consagracao', label: 'Consagração' },
  { value: 'despedida', label: 'Despedida' },
  { value: 'ofertorio', label: 'Ofertório' },
  { value: 'apelo', label: 'Apelo' },
];

const SERVICE_TYPES = [
  { value: 'manha', label: 'Manhã' },
  { value: 'noite', label: 'Noite' },
  { value: 'especial', label: 'Especial' },
  { value: 'estudo', label: 'Estudo' },
];

// ── Auto-Scroller ─────────────────────────────────────────────
// 5 speed levels (px/sec): 8 · 18 · 32 · 52 · 80
const SPEED_LEVELS = [8, 18, 32, 52, 80];
const MIN_SPEED = 0;
const MAX_SPEED = SPEED_LEVELS.length - 1;

/**
 * Rolagem automática. Sem `scrollEl` rola a página; no modo palco rola o
 * container da tela cheia. `stage` posiciona a barra sem a tab bar embaixo.
 */
function AutoScroller({ scrollEl, stage = false }: { scrollEl?: HTMLElement | null; stage?: boolean } = {}) {
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(2); // default: middle

  useEffect(() => {
    const saved = localStorage.getItem('autoScrollSpeedIdx');
    if (saved !== null) {
      setSpeedIdx(parseInt(saved, 10));
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('autoScrollSpeedIdx', speedIdx.toString());
  }, [speedIdx]);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef<number>(0);
  const accRef = useRef<number>(0);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!playing) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      return;
    }
    const pxPerSec = SPEED_LEVELS[speedIdx];
    lastRef.current = performance.now();

    // Enquanto o músico rola com o dedo/roda do mouse, a rolagem automática só
    // "segura" (não briga com o dedo nem com a inércia) e depois continua de onde
    // ele deixou — normalmente ele só pulou para outra parte da música.
    let touching = 0;
    let holdUntil = 0;

    function step(now: number) {
      const dt = (now - lastRef.current) / 1000;
      lastRef.current = now;
      if (touching > 0 || now < holdUntil) {
        accRef.current = 0;
        rafRef.current = requestAnimationFrame(step);
        return;
      }
      accRef.current += pxPerSec * dt;
      const whole = Math.floor(accRef.current);
      if (whole >= 1) {
        // No palco rola o container direto pelo scrollTop (sem opções de comportamento,
        // que variam entre navegadores); na página usa 'instant' para ignorar o
        // scroll-behavior: smooth do <html>.
        if (scrollEl) scrollEl.scrollTop += whole;
        else window.scrollBy({ top: whole, behavior: 'instant' });
        accRef.current -= whole;
      }
      // Chegou ao fim: para sozinho.
      const atBottom = scrollEl
        ? scrollEl.clientHeight + scrollEl.scrollTop >= scrollEl.scrollHeight - 2
        : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) {
        setPlaying(false);
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    }
    rafRef.current = requestAnimationFrame(step);

    const fromBar = (e: Event) => !!barRef.current?.contains(e.target as Node);
    const onTouchStart = (e: TouchEvent) => {
      if (fromBar(e)) return;
      touching = e.touches.length;
    };
    const onTouchEnd = (e: TouchEvent) => {
      touching = e.touches.length;
      // Espera a inércia do deslize acabar antes de voltar a rolar.
      if (touching === 0) holdUntil = performance.now() + 800;
    };
    const onWheel = (e: WheelEvent) => {
      if (fromBar(e)) return;
      holdUntil = performance.now() + 500;
    };
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('wheel', onWheel);
    };
  }, [playing, speedIdx, scrollEl]);

  return (
    <div
      ref={barRef}
      className={`${stage ? 'autoscroll-bar autoscroll-bar--stage z-[65]' : 'autoscroll-bar z-30'} fixed no-print flex items-center gap-2 bg-card/95 backdrop-blur-sm border border-border rounded-full shadow-lg ${playing ? 'pl-2 pr-1 py-1' : 'p-1'}`}
    >
      {/* Parada: só o botão de play, para não cobrir a letra. Rolando: abre os controles à esquerda dele. */}
      {playing && (<>
      {/* Diminuir velocidade */}
      <button
        onClick={() => setSpeedIdx(i => Math.max(MIN_SPEED, i - 1))}
        disabled={speedIdx === MIN_SPEED}
        className="w-11 h-11 flex items-center justify-center rounded-full bg-elevated text-foreground hover:bg-border disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors text-xl font-bold"
        aria-label="Diminuir velocidade"
      >−</button>

      {/* Indicador de velocidade */}
      <div className="flex flex-col items-center gap-1 px-1">
        <div className="flex items-end gap-0.5 h-4" aria-label={`Velocidade ${speedIdx + 1} de ${SPEED_LEVELS.length}`}>
          {SPEED_LEVELS.map((_, i) => (
            <button
              key={i}
              onClick={() => setSpeedIdx(i)}
              className={`w-1.5 rounded-sm cursor-pointer transition-colors ${i <= speedIdx ? 'bg-accent' : 'bg-border'}`}
              style={{ height: `${6 + i * 2.5}px` }}
              aria-label={`Velocidade ${i + 1}`}
            />
          ))}
        </div>
        <Gauge className="w-3 h-3 text-subtle" />
      </div>

      {/* Aumentar velocidade */}
      <button
        onClick={() => setSpeedIdx(i => Math.min(MAX_SPEED, i + 1))}
        disabled={speedIdx === MAX_SPEED}
        className="w-11 h-11 flex items-center justify-center rounded-full bg-elevated text-foreground hover:bg-border disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors text-xl font-bold"
        aria-label="Aumentar velocidade"
      >+</button>
      </>)}

      {/* Play / Pause — alvo grande para tocar sem olhar */}
      <button
        onClick={() => setPlaying(p => !p)}
        className={`w-14 h-14 flex items-center justify-center rounded-full transition-colors cursor-pointer shadow-md
          ${playing ? 'bg-accent text-white' : 'bg-accent/15 text-accent hover:bg-accent/25'}`}
        aria-label={playing ? 'Pausar rolagem' : 'Rolar automaticamente'}
      >
        {playing ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5" />}
      </button>
    </div>
  );
}

// ── Modo palco ────────────────────────────────────────────────

const STAGE_FONT_SIZES: FontSizePreset[] = ['md', 'lg', 'xl', '2xl'];

interface StageViewProps {
  title: string;
  keyLabel: string;
  blocks: ChordBlock[];
  bpm: number;
  timeSignature?: string;
  drumMode: boolean;
  drumStep: number;
  onDrumStepChange: (step: number) => void;
  viewMode: ViewMode;
  transposeSemitones: number;
  simplify: boolean;
  chordColor: string | null;
  prevHref?: string;
  nextHref?: string;
  onChordClick: (chord: string) => void;
  onExit: () => void;
}

/** Tela cheia só com a cifra: letra grande, sem menus, rolagem automática e tela sempre ligada. */
function StageView({
  title, keyLabel, blocks, bpm, timeSignature, drumMode, drumStep, onDrumStepChange, viewMode, transposeSemitones, simplify, chordColor,
  prevHref, nextHref, onChordClick, onExit,
}: StageViewProps) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [fontSize, setFontSize] = useState<FontSizePreset>(() => {
    try {
      const saved = localStorage.getItem('worship_stageFontSize') as FontSizePreset | null;
      if (saved && STAGE_FONT_SIZES.includes(saved)) return saved;
    } catch { /* storage indisponível */ }
    return 'xl';
  });
  const fontIdx = STAGE_FONT_SIZES.indexOf(fontSize);
  const changeFont = (delta: number) => {
    const next = STAGE_FONT_SIZES[Math.min(STAGE_FONT_SIZES.length - 1, Math.max(0, fontIdx + delta))];
    setFontSize(next);
    try { localStorage.setItem('worship_stageFontSize', next); } catch { /* storage indisponível */ }
  };

  // Tela cheia de verdade quando o navegador permite (iPhone não permite: fica a sobreposição).
  // Também trava a rolagem da página de trás e mantém a tela ligada.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const el = document.documentElement;
    let enteredFullscreen = false;
    if (el.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen().then(() => { enteredFullscreen = true; }).catch(() => {});
    }
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onExit(); };
    // Saiu da tela cheia pelo sistema (gesto/Esc): sai do modo palco junto.
    const onFsChange = () => { if (enteredFullscreen && !document.fullscreenElement) onExit(); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFsChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      lock?.release().catch(() => {});
    };
  }, [onExit]);

  return (
    <div
      ref={setScrollEl}
      className="fixed inset-0 z-[60] bg-background overflow-y-auto no-print"
      style={chordColor ? ({ '--chord-color': chordColor } as CSSProperties) : undefined}
      role="dialog"
      aria-label={`Modo palco: ${title}`}
    >
      {/* Barra mínima */}
      <div className="sticky top-0 z-10 flex items-center gap-2 px-4 py-2 bg-background/90 backdrop-blur border-b border-border"
        style={{ paddingTop: 'calc(0.5rem + env(safe-area-inset-top))' }}>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground truncate">{title}</p>
          <p className="text-[11px] font-mono font-semibold text-accent truncate">{keyLabel}</p>
        </div>
        <div className="flex items-center bg-elevated rounded-lg shrink-0">
          <button onClick={() => changeFont(-1)} disabled={fontIdx === 0}
            className="h-10 w-10 flex items-center justify-center text-muted disabled:opacity-30 cursor-pointer"
            aria-label="Diminuir letra">
            <span className="text-xs font-bold">A−</span>
          </button>
          <button onClick={() => changeFont(1)} disabled={fontIdx === STAGE_FONT_SIZES.length - 1}
            className="h-10 w-10 flex items-center justify-center text-muted disabled:opacity-30 cursor-pointer"
            aria-label="Aumentar letra">
            <span className="text-base font-bold">A+</span>
          </button>
        </div>
        <button onClick={onExit}
          className="h-10 px-3 rounded-lg bg-elevated text-foreground text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-border shrink-0"
          aria-label="Sair do modo palco">
          <Minimize2 className="w-4 h-4" />
          <span className="hidden sm:inline">Sair</span>
        </button>
      </div>

      <div className="px-4 md:px-10 py-5 pb-40 max-w-5xl mx-auto">
        {drumMode ? (
          <DrumView
            blocks={blocks}
            bpm={bpm}
            timeSignature={timeSignature}
            fontSize={fontSize}
            step={drumStep}
            onStepChange={onDrumStepChange}
            stage
          />
        ) : blocks.map((block) => (
          <ChordBlockView
            key={block.id}
            block={block}
            viewMode={viewMode}
            fontSize={fontSize}
            transposeSemitones={transposeSemitones}
            simplify={simplify}
            onChordClick={onChordClick}
          />
        ))}

        {(prevHref || nextHref) && (
          <div className="flex items-center gap-3 mt-6">
            {prevHref ? (
              <Link href={`${prevHref}&palco=1`} className="flex-1 flex items-center gap-2 px-4 py-4 rounded-xl bg-elevated text-foreground cursor-pointer">
                <ChevronLeft className="w-5 h-5 text-accent" /><span className="text-sm font-semibold">Anterior</span>
              </Link>
            ) : <div className="flex-1" />}
            {nextHref ? (
              <Link href={`${nextHref}&palco=1`} className="flex-1 flex items-center justify-end gap-2 px-4 py-4 rounded-xl bg-accent text-white cursor-pointer">
                <span className="text-sm font-semibold">Próxima</span><ChevronRight className="w-5 h-5" />
              </Link>
            ) : <div className="flex-1" />}
          </div>
        )}
      </div>

      {!drumMode && <AutoScroller scrollEl={scrollEl} stage />}
    </div>
  );
}

// ── Add to Playlist Modal ─────────────────────────────────────

interface AddToPlaylistModalProps {
  songId: string;
  versionId: string;
  onClose: () => void;
}

/** Playlists com culto já passado somem daqui — só fixas (sem data) e futuras. */
function isAddable(pl: Playlist): boolean {
  if (!pl.serviceDate) return true;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(pl.serviceDate + 'T12:00:00') >= today;
}

/** Junta playlists públicas + particulares do usuário logado (mesma playlist nunca aparece nas duas). */
async function loadAllVisiblePlaylists(isLoggedIn: boolean): Promise<Playlist[]> {
  const { fetchAllPlaylists, fetchPrivatePlaylists } = await import('@/lib/data');
  const [publicData, privateData] = await Promise.all([
    fetchAllPlaylists(),
    isLoggedIn ? fetchPrivatePlaylists() : Promise.resolve([]),
  ]);
  return [...privateData, ...publicData];
}

function AddToPlaylistModal({ songId, versionId, onClose }: AddToPlaylistModalProps) {
  const { data: session } = useSession();
  const isLoggedIn = !!session?.user;
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newServiceType, setNewServiceType] = useState('manha');
  const [newServiceDate, setNewServiceDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [creating, setCreating] = useState(false);
  const addablePlaylists = playlists.filter(isAddable);

  useEffect(() => {
    async function load() {
      try {
        setPlaylists(await loadAllVisiblePlaylists(isLoggedIn));
      } catch {
        /* ignore */
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [isLoggedIn]);

  async function handleAdd(playlistId: string) {
    setAddingId(playlistId);
    try {
      const { addSongToPlaylist } = await import('@/lib/data');
      const pl = playlists.find((p) => p.id === playlistId);
      const sortOrder = pl ? pl.arrangements.length : 0;
      await addSongToPlaylist({ playlistId, masterSongId: songId, versionId, sortOrder });
      setAddedIds((prev) => new Set([...prev, playlistId]));
      // Refresh playlists to update arrangement counts
      setPlaylists(await loadAllVisiblePlaylists(isLoggedIn));
    } catch {
      alert('Erro ao adicionar à playlist.');
    } finally {
      setAddingId(null);
    }
  }

  async function handleCreate() {
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      const { createPlaylist, addSongToPlaylist } = await import('@/lib/data');
      const playlistId = await createPlaylist({
        name: newName.trim(),
        serviceType: newServiceType,
        serviceDate: newServiceDate,
      });
      if (playlistId) {
        await addSongToPlaylist({ playlistId, masterSongId: songId, versionId, sortOrder: 0 });
        setAddedIds((prev) => new Set([...prev, playlistId]));
        setPlaylists(await loadAllVisiblePlaylists(isLoggedIn));
        setShowCreate(false);
        setNewName('');
      } else {
        alert('Erro ao criar playlist.');
      }
    } catch {
      alert('Erro ao criar playlist.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-sm bg-card border border-border rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <ListMusic className="w-4 h-4 text-accent" />
            <span className="text-sm font-bold text-foreground">Adicionar à Playlist</span>
          </div>
          <button onClick={onClose} className="p-1 text-subtle hover:text-foreground cursor-pointer transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto">
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-5 h-5 text-accent animate-spin" />
            </div>
          ) : addablePlaylists.length === 0 ? (
            <p className="text-center text-sm text-subtle py-8">Nenhuma playlist futura ou fixa.</p>
          ) : (
            <div className="divide-y divide-border">
              {addablePlaylists.map((pl) => (
                <div key={pl.id} className="flex items-center justify-between px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate flex items-center gap-1.5">
                      {pl.isPrivate && <Lock className="w-3 h-3 text-subtle shrink-0" />}
                      <span className="truncate">{pl.name}</span>
                    </p>
                    <p className="text-[10px] text-subtle">
                      {pl.serviceDate ? `${new Date(pl.serviceDate + 'T00:00:00').toLocaleDateString('pt-BR')} · ` : pl.isPrivate ? 'Particular · ' : 'Fixa · '}{pl.arrangements.length} música{pl.arrangements.length !== 1 ? 's' : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => handleAdd(pl.id)}
                    disabled={addingId === pl.id || addedIds.has(pl.id)}
                    className={`ml-3 shrink-0 w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                      addedIds.has(pl.id)
                        ? 'bg-success/10 text-success'
                        : 'bg-accent/10 text-accent hover:bg-accent hover:text-white'
                    } disabled:opacity-50`}
                  >
                    {addingId === pl.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : addedIds.has(pl.id) ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-border">
          {!showCreate ? (
            <button
              onClick={() => setShowCreate(true)}
              className="w-full py-2.5 rounded-xl border border-dashed border-accent/40 text-accent text-sm font-medium hover:bg-accent/5 transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Criar nova playlist
            </button>
          ) : (
            <div className="space-y-2">
              <input
                autoFocus
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nome da playlist"
                className="w-full px-3 py-2 bg-elevated border border-border rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:border-accent/50"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newServiceType}
                  onChange={(e) => setNewServiceType(e.target.value)}
                  className="px-2 py-2 bg-elevated border border-border rounded-lg text-xs text-foreground focus:outline-none focus:border-accent/50 cursor-pointer"
                >
                  {SERVICE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
                <input
                  type="date"
                  value={newServiceDate}
                  onChange={(e) => setNewServiceDate(e.target.value)}
                  className="px-2 py-2 bg-elevated border border-border rounded-lg text-xs text-foreground focus:outline-none focus:border-accent/50"
                />
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowCreate(false)}
                  className="flex-1 py-2 rounded-lg bg-elevated text-muted text-xs font-medium hover:bg-border transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleCreate}
                  disabled={!newName.trim() || creating}
                  className="flex-1 py-2 rounded-lg bg-accent text-white text-xs font-medium hover:bg-accent/90 disabled:opacity-40 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Criar e Adicionar'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Edit Song Modal ───────────────────────────────────────────

interface EditSongModalProps {
  song: MasterSong;
  onClose: () => void;
  onSaved: () => void;
}

function EditSongModal({ song, onClose, onSaved }: EditSongModalProps) {
  const defaultVersion = song.versions.find((v) => v.isDefault) || song.versions[0];

  const [title, setTitle] = useState(song.title);
  const [originalComposer, setOriginalComposer] = useState(song.originalComposer || '');
  const [nature, setNature] = useState<SongNature>(song.nature);
  const [selectedTags, setSelectedTags] = useState<LiturgicalTag[]>(song.liturgicalTags);
  const [artists, setArtists] = useState(defaultVersion?.artists.join(', ') || '');
  const [key, setKey] = useState<string>(defaultVersion?.key || '');
  const [bpm, setBpm] = useState(String(defaultVersion?.bpm || ''));
  const [timeSignature, setTimeSignature] = useState(defaultVersion?.timeSignature || '');
  const [youtubeUrl, setYoutubeUrl] = useState(defaultVersion?.youtubeUrl || '');
  const [saving, setSaving] = useState(false);

  const toggleTag = (tag: LiturgicalTag) =>
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );

  async function handleSave() {
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      const { updateSongMetadata, updateVersionMetadata } = await import('@/lib/data');
      const [songOk] = await Promise.all([
        updateSongMetadata(song.id, {
          title: title.trim(),
          originalComposer: originalComposer.trim() || undefined,
          nature,
          liturgicalTags: selectedTags,
        }),
        defaultVersion
          ? updateVersionMetadata(defaultVersion.id, {
              key: key.trim() || undefined,
              bpm: parseInt(bpm) || undefined,
              // Só envia quando muda — evita tocar na coluna à toa.
              timeSignature:
                timeSignature !== (defaultVersion.timeSignature || '') ? timeSignature : undefined,
              youtubeUrl: youtubeUrl.trim() || undefined,
              artists: artists
                .split(',')
                .map((a) => a.trim())
                .filter(Boolean),
            })
          : Promise.resolve(true),
      ]);
      if (songOk) {
        onSaved();
      } else {
        alert('Erro ao salvar. Tente novamente.');
      }
    } catch {
      alert('Erro ao salvar. Verifique a conexão.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Pencil className="w-4 h-4 text-accent" />
            <span className="text-sm font-bold text-foreground">Editar Música</span>
          </div>
          <button onClick={onClose} className="p-1 text-subtle hover:text-foreground cursor-pointer transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto max-h-[70vh] px-4 py-4 space-y-3">
          {/* Song fields */}
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">Título *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground focus:outline-none focus:border-accent/50"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">Compositor Original</label>
            <input
              type="text"
              value={originalComposer}
              onChange={(e) => setOriginalComposer(e.target.value)}
              placeholder="Ex: Hillsong"
              className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:border-accent/50"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">Tipo</label>
            <select
              value={nature}
              onChange={(e) => setNature(e.target.value as SongNature)}
              className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground focus:outline-none focus:border-accent/50 cursor-pointer"
            >
              <option value="louvor">Louvor</option>
              <option value="hino">Hino</option>
            </select>
          </div>

          {/* Version fields */}
          {defaultVersion && (
            <>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">
                  Artista(s) (separados por vírgula)
                </label>
                <input
                  type="text"
                  value={artists}
                  onChange={(e) => setArtists(e.target.value)}
                  placeholder="Aline Barros, Diante do Trono"
                  className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:border-accent/50"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">Tom</label>
                  <input
                    type="text"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    placeholder="D"
                    className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:border-accent/50"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">BPM</label>
                  <input
                    type="number"
                    value={bpm}
                    onChange={(e) => setBpm(e.target.value)}
                    placeholder="72"
                    className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:border-accent/50"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">Compasso</label>
                <div className="flex gap-1.5 flex-wrap">
                  {['', ...TIME_SIGNATURES].map((ts) => (
                    <button
                      key={ts || 'none'}
                      type="button"
                      onClick={() => setTimeSignature(ts)}
                      className={`px-3 py-2 rounded-lg text-xs font-mono font-bold cursor-pointer transition-all ${
                        timeSignature === ts ? 'bg-accent text-white' : 'bg-elevated text-muted hover:bg-border'
                      }`}
                    >
                      {ts || '—'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">YouTube (opcional)</label>
                <input
                  type="url"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://youtube.com/watch?v=..."
                  className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:border-accent/50"
                />
              </div>
            </>
          )}

          {/* Liturgical tags */}
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-2 flex items-center gap-1.5">
              <Tag className="w-3 h-3 text-accent" />
              Momentos Litúrgicos
            </label>
            <div className="flex flex-wrap gap-2">
              {LITURGICAL_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => toggleTag(opt.value)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
                    selectedTags.includes(opt.value)
                      ? 'bg-accent text-white'
                      : 'bg-elevated text-muted hover:bg-border'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-border flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-elevated text-foreground font-semibold text-sm hover:bg-border transition-all cursor-pointer"
          >
            Cancelar
          </button>
          <button
            onClick={handleSave}
            disabled={!title.trim() || saving}
            className="flex-1 py-2.5 rounded-xl bg-accent text-white font-semibold text-sm hover:bg-accent/90 disabled:opacity-40 transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Analysis Editor Modal ─────────────────────────────────────

interface AnalysisEditorModalProps {
  song: MasterSong;
  analyzedByDefault: string;
  onClose: () => void;
  onSaved: () => void;
}

function AnalysisEditorModal({ song, analyzedByDefault, onClose, onSaved }: AnalysisEditorModalProps) {
  const existing = song.analysis;
  const [status, setStatus] = useState<'approved' | 'rejected' | 'pending'>(existing?.status ?? 'pending');
  const [justification, setJustification] = useState(existing?.justification ?? '');
  const [refs, setRefs] = useState((existing?.scriptureReferences ?? []).join(', '));
  const [analyzedBy, setAnalyzedBy] = useState(existing?.analyzedBy || analyzedByDefault);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      const { upsertSongAnalysis } = await import('@/lib/data');
      const ok = await upsertSongAnalysis(song.id, {
        status,
        justification: justification.trim(),
        analyzedBy: analyzedBy.trim(),
        scriptureReferences: refs
          .split(',')
          .map((r) => r.trim())
          .filter(Boolean),
      });
      if (ok) onSaved();
      else alert('Erro ao salvar análise. Tente novamente.');
    } catch {
      alert('Erro ao salvar análise. Verifique a conexão.');
    } finally {
      setSaving(false);
    }
  }

  const STATUS_OPTIONS: { value: 'approved' | 'pending' | 'rejected'; label: string }[] = [
    { value: 'approved', label: 'Aprovado' },
    { value: 'pending', label: 'Pendente' },
    { value: 'rejected', label: 'Rejeitado' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-accent" />
            <span className="text-sm font-bold text-foreground">Parecer Teológico</span>
          </div>
          <button onClick={onClose} className="p-1 text-subtle hover:text-foreground cursor-pointer transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto max-h-[70vh] px-4 py-4 space-y-3">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">Situação</label>
            <div className="grid grid-cols-3 gap-2">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setStatus(opt.value)}
                  className={`py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                    status === opt.value
                      ? opt.value === 'approved'
                        ? 'bg-success text-white'
                        : opt.value === 'rejected'
                          ? 'bg-danger text-white'
                          : 'bg-warning text-white'
                      : 'bg-elevated text-muted hover:bg-border'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">Parecer pastoral</label>
            <textarea
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              rows={5}
              placeholder="Justificativa teológica da avaliação…"
              className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:border-accent/50 resize-none"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">
              Referências bíblicas (separadas por vírgula)
            </label>
            <input
              type="text"
              value={refs}
              onChange={(e) => setRefs(e.target.value)}
              placeholder="Salmos 100, João 4:24"
              className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:border-accent/50"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-subtle mb-1 block">Avaliado por</label>
            <input
              type="text"
              value={analyzedBy}
              onChange={(e) => setAnalyzedBy(e.target.value)}
              className="w-full px-3 py-2.5 bg-elevated border border-border rounded-lg text-sm text-foreground placeholder:text-subtle focus:outline-none focus:border-accent/50"
            />
          </div>
        </div>

        <div className="px-4 py-3 border-t border-border flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-elevated text-foreground font-semibold text-sm hover:bg-border transition-all cursor-pointer"
          >
            Cancelar
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex-1 py-2.5 rounded-xl bg-accent text-white font-semibold text-sm hover:bg-accent/90 disabled:opacity-40 transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Salvar Parecer'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Key distance helper ───────────────────────────────────────
// Smallest semitone shift (−6..+6) from one key to another, so applying a
// playlist's service key transposes the chart by the minimal amount.
const KEY_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KEY_FLAT_TO_SHARP: Record<string, string> = {
  Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#', Cb: 'B', Fb: 'E',
};
function keyRootIndex(key: string): number | null {
  const m = key.match(/^([A-G])(#|b)?/);
  if (!m) return null;
  const root = KEY_FLAT_TO_SHARP[m[1] + (m[2] || '')] ?? m[1] + (m[2] || '');
  const idx = KEY_NOTES.indexOf(root);
  return idx === -1 ? null : idx;
}
function semitonesBetween(from: string, to: string): number {
  const a = keyRootIndex(from);
  const b = keyRootIndex(to);
  if (a === null || b === null) return 0;
  let d = ((b - a) % 12 + 12) % 12;
  if (d > 6) d -= 12;
  return d;
}

// ── Main page ─────────────────────────────────────────────────

export default function SongPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const playlistId = searchParams.get('pl');
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const plKeyApplied = useRef(false);


  const [song, setSong] = useState<MasterSong | null | undefined>(undefined);
  // Anônimo sempre começa só na letra; quem está logado recebe a preferência
  // salva na conta (ou cifra+letra, se nunca escolheu nada) assim que carrega.
  const [viewMode, setViewMode] = useState<ViewMode>('lyrics_only');
  const [fontSize, setFontSize] = useState<FontSizePreset>('md');
  const [transposeSemitones, setTransposeSemitones] = useState(0);
  const [capo, setCapo] = useState(0);
  const [chordColor, setChordColor] = useState<string | null>(null);
  const [simplify, setSimplify] = useState(false);
  // Visão do baterista: preferência do aparelho; o passo é a parte da música em que ele está.
  const [drumMode, setDrumMode] = useState(false);
  const [drumStep, setDrumStep] = useState(0);
  const [stageMode, setStageMode] = useState(() => searchParams.get('palco') === '1');
  const [diagramChord, setDiagramChord] = useState<string | null>(null);
  const exitStage = useCallback(() => {
    setStageMode(false);
    // Tira o ?palco=1 da URL sem recarregar, para um F5 não reabrir o palco.
    const url = new URL(window.location.href);
    if (url.searchParams.has('palco')) {
      url.searchParams.delete('palco');
      window.history.replaceState(window.history.state, '', url.toString());
    }
  }, []);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [showAddToPlaylist, setShowAddToPlaylist] = useState(false);
  const [showSuggest, setShowSuggest] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggested, setSuggested] = useState(false);
  const [showEditSong, setShowEditSong] = useState(false);
  const [showAnalysisEditor, setShowAnalysisEditor] = useState(false);
  const [showEditBlocks, setShowEditBlocks] = useState(false);
  const [editBlocks, setEditBlocks] = useState<ChordBlock[]>([]);
  const [markAsAdjusted, setMarkAsAdjusted] = useState(false);
  const [savingBlocks, setSavingBlocks] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [lastPlayedDate, setLastPlayedDate] = useState<string | null>(null);
  const prefsLoaded = useRef(false);
  const { isActive: wakeLockActive, isSupported: wakeLockSupported, toggle: toggleWakeLock } = useWakeLock();

  const loadSong = useCallback(async () => {
    // Capotraste é por música: cada uma lembra a casa usada da última vez neste aparelho.
    try {
      const saved = parseInt(localStorage.getItem(`worship_capo:${id}`) ?? '0', 10);
      setCapo(Number.isFinite(saved) && saved >= 0 && saved <= MAX_CAPO ? saved : 0);
    } catch {
      setCapo(0);
    }
    try {
      const { fetchSongById } = await import('@/lib/data');
      const dbSong = await fetchSongById(id);
      if (dbSong) {
        setSong(dbSong);
      } else {
        const { mockSongs } = await import('@/data/mock-songs');
        setSong(mockSongs.find((s) => s.id === id) || null);
      }
    } catch {
      const { mockSongs } = await import('@/data/mock-songs');
      setSong(mockSongs.find((s) => s.id === id) || null);
    }
  }, [id]);

  // Load saved display preferences once
  useEffect(() => {
    if (prefsLoaded.current) return;
    prefsLoaded.current = true;
    const savedSize = localStorage.getItem('worship_fontSize') as FontSizePreset | null;
    if (savedSize && ['sm', 'md', 'lg', 'xl', '2xl'].includes(savedSize)) setFontSize(savedSize);
    try {
      const savedColor = localStorage.getItem('worship_chordColor');
      if (savedColor && CHORD_COLORS.some((c) => c.value === savedColor)) setChordColor(savedColor);
      if (localStorage.getItem('worship_simplifyChords') === '1') setSimplify(true);
      if (localStorage.getItem('worship_drumMode') === '1') setDrumMode(true);
    } catch { /* storage indisponível */ }
  }, []);

  // Usuário logado: aplica a preferência de visualização salva na conta
  // (cifra+letra por padrão se ele nunca escolheu nada explicitamente).
  useEffect(() => {
    const email = session?.user?.email;
    if (!email) return;
    let cancelled = false;
    (async () => {
      const { fetchUserViewModePreference } = await import('@/lib/data');
      const saved = await fetchUserViewModePreference(email);
      if (!cancelled) setViewMode(saved ?? 'chords_and_lyrics');
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.email]);

  // Load last played date from playlists
  useEffect(() => {
    async function loadLastPlayed() {
      try {
        const { fetchAllPlaylists } = await import('@/lib/data');
        const allPlaylists = await fetchAllPlaylists();
        const playlistsWithSong = allPlaylists
          .filter((pl) => pl.serviceDate && pl.arrangements.some((a) => a.masterSongId === id))
          .sort((a, b) => (b.serviceDate ?? '').localeCompare(a.serviceDate ?? ''));
        if (playlistsWithSong.length > 0) {
          setLastPlayedDate(playlistsWithSong[0].serviceDate);
        }
      } catch { /* ignore */ }
    }
    loadLastPlayed();
  }, [id]);

  useEffect(() => {
    loadSong();
  }, [loadSong]);

  const hasSession = !!session?.user;
  // Load the playlist context when opened from a playlist (?pl=<id>),
  // enabling per-song service key and prev/next navigation.
  useEffect(() => {
    plKeyApplied.current = false;
    if (!playlistId) {
      setPlaylist(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { fetchPlaylistById, fetchPrivatePlaylists } = await import('@/lib/data');
      let pl = await fetchPlaylistById(playlistId);
      // Playlist particular: a leitura anônima (RLS) não a enxerga, então busca
      // nas particulares do usuário logado (rota server-side que confere a sessão).
      if (!pl && hasSession) {
        pl = (await fetchPrivatePlaylists()).find((p) => p.id === playlistId) ?? null;
      }
      if (!cancelled) setPlaylist(pl);
    })();
    return () => { cancelled = true; };
  }, [playlistId, id, hasSession]);

  // Apply the playlist's service key for this song once, as the initial transpose.
  useEffect(() => {
    if (plKeyApplied.current) return;
    if (!playlist || !song) return;
    const arr = playlist.arrangements.find((a) => a.masterSongId === id);
    plKeyApplied.current = true;
    if (!arr?.transposedKey) return;
    const dv = song.versions.find((v) => v.isDefault) || song.versions[0];
    if (!dv) return;
    const semis = semitonesBetween(dv.key, arr.transposedKey);
    if (semis !== 0) setTransposeSemitones(semis);
  }, [playlist, song, id]);

  if (song === undefined) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 text-accent animate-spin" />
      </div>
    );
  }

  if (!song) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <Music2 className="w-12 h-12 text-subtle mx-auto mb-4" />
          <h2 className="text-lg font-semibold text-foreground">Música não encontrada</h2>
          <Link href="/" className="text-sm text-accent hover:underline mt-2 block cursor-pointer">
            Voltar ao início
          </Link>
        </div>
      </div>
    );
  }

  const defaultVersion = song.versions.find((v) => v.isDefault) || song.versions[0];
  const activeVersion = selectedVersionId
    ? song.versions.find((v) => v.id === selectedVersionId) || defaultVersion
    : defaultVersion;

  if (!activeVersion) return null;

  const analysis = song.analysis;
  const approvalStatus = analysis?.status || 'pending';
  const isAdmin = (session?.user as any)?.isAdmin === true;
  const isLoggedIn = !!session?.user;

  // Playlist navigation context (prev/next in the service order)
  const plArrangements = playlist?.arrangements ?? [];
  const plIndex = playlistId ? plArrangements.findIndex((a) => a.masterSongId === id) : -1;
  const inPlaylist = plIndex >= 0;
  const prevArr = plIndex > 0 ? plArrangements[plIndex - 1] : null;
  const nextArr = inPlaylist && plIndex < plArrangements.length - 1 ? plArrangements[plIndex + 1] : null;
  const plHref = (songId: string) => `/musica/${songId}?pl=${playlistId}`;

  const handleFontSizeChange = (size: FontSizePreset) => {
    setFontSize(size);
    localStorage.setItem('worship_fontSize', size);
  };

  const handleCapoChange = (n: number) => {
    setCapo(n);
    try {
      if (n === 0) localStorage.removeItem(`worship_capo:${id}`);
      else localStorage.setItem(`worship_capo:${id}`, String(n));
    } catch { /* storage indisponível */ }
  };

  const handleSimplifyChange = (on: boolean) => {
    setSimplify(on);
    try {
      if (on) localStorage.setItem('worship_simplifyChords', '1');
      else localStorage.removeItem('worship_simplifyChords');
    } catch { /* storage indisponível */ }
  };

  const handleDrumModeChange = (on: boolean) => {
    setDrumMode(on);
    try {
      if (on) localStorage.setItem('worship_drumMode', '1');
      else localStorage.removeItem('worship_drumMode');
    } catch { /* storage indisponível */ }
  };

  const handleChordColorChange = (color: string | null) => {
    setChordColor(color);
    try {
      if (color === null) localStorage.removeItem('worship_chordColor');
      else localStorage.setItem('worship_chordColor', color);
    } catch { /* storage indisponível */ }
  };

  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    // Só persiste pra quem está logado — anônimo sempre volta a "só letra"
    // na próxima visita.
    if (session?.user?.email) {
      import('@/lib/data').then(({ saveUserViewModePreference }) => saveUserViewModePreference(mode));
    }
  };

  const handleDeleteSong = async () => {
    setDeleting(true);
    try {
      const { deleteSong } = await import('@/lib/data');
      const ok = await deleteSong(song!.id);
      if (ok) {
        window.location.href = '/musicas';
      } else {
        alert('Erro ao excluir música.');
        setDeleting(false);
      }
    } catch {
      alert('Erro ao excluir música.');
      setDeleting(false);
    }
  };

  const handleSuggest = async () => {
    const user = session?.user;
    if (!user || suggesting) return;
    setSuggesting(true);
    try {
      const { addSuggestion } = await import('@/lib/data');
      await addSuggestion({
        masterSongId: song!.id,
        email: user.email!,
        name: user.name || user.email!,
      });
      setSuggested(true);
      setShowSuggest(false);
    } catch {
      alert('Erro ao sugerir. Tente novamente.');
    } finally {
      setSuggesting(false);
    }
  };

  const handleToggleArchived = async () => {
    if (!song) return;
    const { updateSongMetadata } = await import('@/lib/data');
    const ok = await updateSongMetadata(song.id, { isArchived: !song.isArchived });
    if (ok) loadSong();
    else alert('Erro ao arquivar. Tente novamente.');
  };

  const handleOpenEditBlocks = () => {
    setEditBlocks(activeVersion.blocks.map((b) => ({ ...b })));
    setMarkAsAdjusted(song?.isAdjusted ?? false);
    setShowEditBlocks(true);
  };

  const handleSaveBlocks = async () => {
    if (savingBlocks) return;
    setSavingBlocks(true);
    try {
      const { updateVersionBlocks, updateSongMetadata } = await import('@/lib/data');
      const promises: Promise<boolean>[] = [updateVersionBlocks(activeVersion.id, editBlocks)];
      // Save isAdjusted if it changed
      if (song && markAsAdjusted !== song.isAdjusted) {
        promises.push(updateSongMetadata(song.id, { isAdjusted: markAsAdjusted }));
      }
      const results = await Promise.all(promises);
      if (results.every(Boolean)) {
        setShowEditBlocks(false);
        loadSong();
      } else {
        alert('Erro ao salvar blocos. Tente novamente.');
      }
    } catch {
      alert('Erro ao salvar blocos. Verifique a conexão.');
    } finally {
      setSavingBlocks(false);
    }
  };

  return (
    <div
      className="min-h-screen pb-44 md:pb-28"
      style={chordColor ? ({ '--chord-color': chordColor } as CSSProperties) : undefined}
    >
      {/* Auto-scroll widget (no palco, a tela cheia tem a sua própria) */}
      {!stageMode && !drumMode && <AutoScroller />}

      {stageMode && (
        <StageView
          title={song.title}
          keyLabel={
            `Tom: ${transposeKey(activeVersion.key, transposeSemitones)}` +
            (capo > 0 ? ` · Capo ${capo}ª (formas em ${transposeKey(activeVersion.key, transposeSemitones - capo)})` : '') +
            (activeVersion.bpm ? ` · ${activeVersion.bpm} BPM` : '')
          }
          blocks={activeVersion.blocks}
          bpm={activeVersion.bpm}
          timeSignature={activeVersion.timeSignature}
          drumMode={drumMode}
          drumStep={drumStep}
          onDrumStepChange={setDrumStep}
          viewMode={viewMode}
          transposeSemitones={transposeSemitones - capo}
          simplify={simplify}
          chordColor={chordColor}
          prevHref={prevArr ? plHref(prevArr.masterSongId) : undefined}
          nextHref={nextArr ? plHref(nextArr.masterSongId) : undefined}
          onChordClick={setDiagramChord}
          onExit={exitStage}
        />
      )}

      {diagramChord && <ChordDiagram symbol={diagramChord} onClose={() => setDiagramChord(null)} />}

      {/* Modals */}
      {showAddToPlaylist && (
        <AddToPlaylistModal
          songId={song.id}
          versionId={activeVersion.id}
          onClose={() => setShowAddToPlaylist(false)}
        />
      )}
      {showEditSong && (
        <EditSongModal
          song={song}
          onClose={() => setShowEditSong(false)}
          onSaved={() => {
            setShowEditSong(false);
            loadSong();
          }}
        />
      )}
      {showAnalysisEditor && (
        <AnalysisEditorModal
          song={song}
          analyzedByDefault={session?.user?.name || ''}
          onClose={() => setShowAnalysisEditor(false)}
          onSaved={() => {
            setShowAnalysisEditor(false);
            loadSong();
          }}
        />
      )}

      {/* Suggest modal */}
      {showSuggest && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setShowSuggest(false)}>
          <div className="w-full max-w-sm bg-card border border-border rounded-2xl p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-accent/10 flex items-center justify-center shrink-0">
                <Lightbulb className="w-5 h-5 text-accent" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">Sugerir Música</h2>
                <p className="text-xs text-muted">para a próxima playlist</p>
              </div>
            </div>
            <p className="text-sm text-muted mb-4">
              Sugerir <strong className="text-foreground">{song?.title}</strong> como sugestão para a próxima playlist?
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setShowSuggest(false)}
                className="flex-1 py-2.5 rounded-xl bg-elevated text-foreground font-semibold text-sm hover:bg-border cursor-pointer transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={handleSuggest}
                disabled={suggesting}
                className="flex-1 py-2.5 rounded-xl bg-accent text-white font-semibold text-sm hover:bg-accent/90 disabled:opacity-40 cursor-pointer transition-all flex items-center justify-center gap-2"
              >
                {suggesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Lightbulb className="w-4 h-4" /> Sugerir</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Blocks fullscreen */}
      {showEditBlocks && (
        <div className="fixed inset-0 z-50 flex flex-col bg-background">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card shrink-0 gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <LayoutList className="w-4 h-4 text-accent shrink-0" />
              <span className="text-sm font-bold text-foreground truncate">{song.title}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {/* Ajustada toggle */}
              <button
                onClick={() => setMarkAsAdjusted(!markAsAdjusted)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer
                  ${markAsAdjusted ? 'bg-success/10 text-success' : 'bg-elevated text-muted hover:bg-border'}`}
                title={markAsAdjusted ? 'Cifra marcada como ajustada' : 'Marcar como ajustada'}
              >
                {markAsAdjusted
                  ? <CheckCircle2 className="w-3.5 h-3.5" />
                  : <Circle className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{markAsAdjusted ? 'Ajustada' : 'Marcar Ajustada'}</span>
              </button>
              <button
                onClick={() => setShowEditBlocks(false)}
                className="px-3 py-1.5 rounded-lg bg-elevated text-muted text-xs font-semibold hover:bg-border transition-all cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveBlocks}
                disabled={savingBlocks}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent/90 disabled:opacity-40 transition-all cursor-pointer"
              >
                {savingBlocks ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Salvar
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <BlockEditor blocks={editBlocks} onChange={setEditBlocks} />
          </div>
        </div>
      )}

      {/* Delete confirm */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setShowDeleteConfirm(false)}>
          <div className="w-full max-w-sm bg-card border border-border rounded-2xl p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-danger/10 flex items-center justify-center">
                <Trash2 className="w-5 h-5 text-danger" />
              </div>
              <h2 className="text-base font-bold text-foreground">Excluir Música</h2>
            </div>
            <p className="text-sm text-muted mb-5">
              Tem certeza que deseja excluir <strong>{song.title}</strong>? Esta ação não pode ser desfeita.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 py-2.5 rounded-xl bg-elevated text-foreground font-semibold text-sm hover:bg-border transition-all cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={handleDeleteSong}
                disabled={deleting}
                className="flex-1 py-2.5 rounded-xl bg-danger text-white font-semibold text-sm hover:bg-danger/90 disabled:opacity-40 transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Back Nav */}
      <div className="px-4 py-3 no-print flex items-center justify-between gap-2">
        <Link
          href={inPlaylist ? `/playlists/${playlistId}` : '/'}
          className="inline-flex items-center gap-2 text-sm text-muted hover:text-accent transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          {inPlaylist ? 'Voltar à playlist' : 'Voltar'}
        </Link>
        {inPlaylist && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-subtle bg-elevated px-2.5 py-1 rounded-md">
            <ListMusic className="w-3 h-3" />
            {plIndex + 1} de {plArrangements.length}
          </span>
        )}
      </div>

      {/* Cabeçalho compacto: o resto fica em "Detalhes" */}
      <div className="px-5 md:px-8 mb-2 no-print">
        <h1 className="text-xl md:text-2xl font-bold text-foreground tracking-tight leading-tight break-words">
          {song.title}
        </h1>
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-xs text-muted">
            {activeVersion.artists.join(', ')}
            {song.isArchived && <span className="font-bold text-subtle"> · Arquivada</span>}
          </p>
          <button
            onClick={() => setShowDetails((v) => !v)}
            aria-expanded={showDetails}
            className="shrink-0 h-11 -my-1 pl-3 flex items-center gap-1 text-xs font-semibold text-accent cursor-pointer"
          >
            Detalhes
            {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {showDetails && (
          <div className="mb-3 animate-fade-in">
            {song.originalComposer && (
              <p className="text-xs text-muted">Compositor: {song.originalComposer}</p>
            )}
            {/* Tags */}
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              <span
                className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                  song.nature === 'hino' ? 'bg-info/10 text-info' : 'bg-accent-subtle text-accent'
                }`}
              >
                {song.nature === 'hino' ? 'Hino' : 'Louvor'}
              </span>
              {song.liturgicalTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 text-[10px] text-subtle bg-elevated px-2 py-0.5 rounded-md"
                >
                  <Tag className="w-2.5 h-2.5" />
                  {liturgicalTagLabels[tag]}
                </span>
              ))}
              {lastPlayedDate && (
                <span className="inline-flex items-center gap-1 text-[10px] text-subtle bg-elevated px-2 py-0.5 rounded-md">
                  <Clock className="w-2.5 h-2.5" />
                  Tocada em {new Date(lastPlayedDate + 'T12:00:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Ações numa linha só; no celular ela desliza de lado */}
        <div className="action-row flex items-center gap-2 -mx-5 px-5 md:mx-0 md:px-0 overflow-x-auto md:flex-wrap">
          {isLoggedIn && (
            <>
              <button
                onClick={() => setShowAddToPlaylist(true)}
                className="flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 min-h-11 rounded-lg bg-accent/10 text-accent text-xs font-semibold hover:bg-accent hover:text-white transition-all cursor-pointer"
                title="Adicionar à playlist"
              >
                <Plus className="w-3.5 h-3.5" />
                Playlist
              </button>
              <button
                onClick={() => suggested ? undefined : setShowSuggest(true)}
                disabled={suggested}
                className={`flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 min-h-11 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  suggested
                    ? 'bg-success/10 text-success cursor-default'
                    : 'bg-elevated text-muted hover:bg-border'
                }`}
                title="Sugerir para próxima playlist"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                {suggested ? 'Sugerida!' : 'Sugerir'}
              </button>
            </>
          )}
          {/* Wake Lock Toggle */}
          {wakeLockSupported && (
            <button
              onClick={toggleWakeLock}
              aria-pressed={wakeLockActive}
              className={`inline-flex shrink-0 whitespace-nowrap items-center gap-2 px-3 min-h-11 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                wakeLockActive
                  ? 'bg-accent/10 text-accent border border-accent/30'
                  : 'bg-elevated text-muted hover:bg-border'
              }`}
            >
              <MonitorSmartphone className="w-4 h-4" />
              {wakeLockActive ? 'Tela ligada' : 'Manter tela ligada'}
            </button>
          )}

          {/* YouTube Link */}
          {activeVersion.youtubeUrl && (
            <a
              href={activeVersion.youtubeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-2 px-3 min-h-11 rounded-lg bg-danger/10 text-danger text-xs font-medium hover:bg-danger/20 transition-colors cursor-pointer"
            >
              <PlayCircle className="w-4 h-4" />
              YouTube
              <ExternalLink className="w-3 h-3" />
            </a>
          )}

          {isAdmin && (
            <>
              <button
                onClick={() => setShowEditSong(true)}
                className="flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 min-h-11 rounded-lg bg-elevated text-muted text-xs font-semibold hover:bg-border transition-all cursor-pointer"
                title="Editar metadados"
              >
                <Pencil className="w-3.5 h-3.5" />
                Metadados
              </button>
              <button
                onClick={() => setShowAnalysisEditor(true)}
                className="flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 min-h-11 rounded-lg bg-elevated text-muted text-xs font-semibold hover:bg-border transition-all cursor-pointer"
                title="Avaliar parecer teológico"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Avaliar
              </button>
              <button
                onClick={handleOpenEditBlocks}
                className="flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 min-h-11 rounded-lg bg-elevated text-muted text-xs font-semibold hover:bg-border transition-all cursor-pointer"
                title="Editar blocos da cifra"
              >
                <LayoutList className="w-3.5 h-3.5" />
                Editar Cifra
              </button>
              <button
                onClick={handleToggleArchived}
                className="flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 min-h-11 rounded-lg bg-elevated text-muted text-xs font-semibold hover:bg-border transition-all cursor-pointer"
                title={song.isArchived ? 'Desarquivar' : 'Arquivar'}
              >
                {song.isArchived ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                {song.isArchived ? 'Desarquivar' : 'Arquivar'}
              </button>
              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 min-h-11 rounded-lg bg-danger/10 text-danger text-xs font-semibold hover:bg-danger/20 transition-all cursor-pointer md:ml-auto"
                title="Excluir música"
                aria-label="Excluir música"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        {/* Analysis Badge */}
        {analysis && (
          <button
            onClick={() => setShowAnalysis(!showAnalysis)}
            className={`mt-3 w-full flex items-center justify-between px-4 py-2.5 rounded-xl border cursor-pointer transition-all duration-200 ${
              approvalStatus === 'approved'
                ? 'border-success/20 bg-success/5 hover:bg-success/10'
                : approvalStatus === 'rejected'
                  ? 'border-danger/20 bg-danger/5 hover:bg-danger/10'
                  : 'border-warning/20 bg-warning/5 hover:bg-warning/10'
            }`}
          >
            <div className="flex items-center gap-2">
              {approvalStatus === 'approved' ? (
                <ShieldCheck className="w-4 h-4 text-success" />
              ) : approvalStatus === 'rejected' ? (
                <ShieldAlert className="w-4 h-4 text-danger" />
              ) : (
                <ShieldQuestion className="w-4 h-4 text-warning" />
              )}
              <span
                className={`text-xs font-semibold ${
                  approvalStatus === 'approved'
                    ? 'text-success'
                    : approvalStatus === 'rejected'
                      ? 'text-danger'
                      : 'text-warning'
                }`}
              >
                Análise Teológica:{' '}
                {approvalStatus === 'approved'
                  ? 'Aprovado'
                  : approvalStatus === 'rejected'
                    ? 'Rejeitado'
                    : 'Pendente'}
              </span>
            </div>
            {showAnalysis ? (
              <ChevronUp className="w-4 h-4 text-subtle" />
            ) : (
              <ChevronDown className="w-4 h-4 text-subtle" />
            )}
          </button>
        )}

        {/* Analysis Expanded */}
        {showAnalysis && analysis && analysis.justification && (
          <div className="mt-2 px-4 py-3 bg-elevated rounded-xl border border-border animate-fade-in">
            <div className="flex items-center gap-2 mb-2">
              <BookOpen className="w-4 h-4 text-accent" />
              <span className="text-xs font-bold text-foreground">Parecer Pastoral</span>
            </div>
            <p className="text-sm text-muted leading-relaxed">{analysis.justification}</p>
            {analysis.scriptureReferences && analysis.scriptureReferences.length > 0 && (
              <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-semibold text-subtle">Referências:</span>
                {analysis.scriptureReferences.map((ref) => (
                  <span
                    key={ref}
                    className="text-[10px] text-accent bg-accent-subtle px-2 py-0.5 rounded-md"
                  >
                    {ref}
                  </span>
                ))}
              </div>
            )}
            {analysis.analyzedBy && (
              <p className="text-[10px] text-subtle mt-2">
                Analisado por: {analysis.analyzedBy}
                {analysis.analyzedAt &&
                  ` em ${new Date(analysis.analyzedAt).toLocaleDateString('pt-BR')}`}
              </p>
            )}
          </div>
        )}

        {/* Version Selector */}
        {song.versions.length > 1 && (
          <div className="mt-3">
            <button
              onClick={() => setShowVersions(!showVersions)}
              className="flex items-center gap-2 text-xs text-accent font-medium cursor-pointer hover:underline"
            >
              {showVersions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {song.versions.length} versões disponíveis
            </button>
            {showVersions && (
              <div className="mt-2 space-y-1.5 animate-fade-in">
                {song.versions.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => {
                      setSelectedVersionId(v.id);
                      setTransposeSemitones(0);
                      setDrumStep(0);
                      setShowVersions(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm cursor-pointer transition-all duration-200 ${
                      v.id === activeVersion.id
                        ? 'bg-accent-subtle border border-accent/30 text-accent'
                        : 'bg-elevated hover:bg-border text-muted'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{v.artists.join(', ')}</span>
                      {v.isDefault && (
                        <span className="text-[9px] font-bold uppercase tracking-wider text-accent bg-accent-subtle px-1.5 py-0.5 rounded">
                          padrão
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs">{v.key}</span>
                      <span className="text-xs text-subtle">{v.bpm > 0 ? `${v.bpm} BPM` : 'BPM —'}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Print-only header */}
      <div className="hidden print:block px-5 pb-3 border-b border-gray-300 mb-4">
        <h1 className="text-2xl font-bold">{song.title}</h1>
        {activeVersion.artists.length > 0 && (
          <p className="text-sm text-gray-600 mt-0.5">{activeVersion.artists.join(', ')}</p>
        )}
        <p className="text-sm font-mono mt-0.5">
          Tom: {transposeKey(activeVersion.key, transposeSemitones)}
          {capo > 0 ? `  ·  Capo ${capo}ª (formas em ${transposeKey(activeVersion.key, transposeSemitones - capo)})` : ''}
          {activeVersion.bpm ? `  ·  ${activeVersion.bpm} BPM` : ''}
        </p>
      </div>

      {/* Chord Display Area */}
      <ChordToolbar
        currentKey={activeVersion.key}
        bpm={activeVersion.bpm}
        timeSignature={activeVersion.timeSignature}
        viewMode={viewMode}
        fontSize={fontSize}
        transposeSemitones={transposeSemitones}
        capo={capo}
        chordColor={chordColor}
        simplify={simplify}
        drumMode={drumMode}
        onDrumModeChange={handleDrumModeChange}
        onViewModeChange={handleViewModeChange}
        onFontSizeChange={handleFontSizeChange}
        onTransposeChange={setTransposeSemitones}
        onCapoChange={handleCapoChange}
        onChordColorChange={handleChordColorChange}
        onSimplifyChange={handleSimplifyChange}
        onStageMode={() => setStageMode(true)}
      />

      {/* Blocks — com capo, mostra as formas (tom que soa − casa do capo) */}
      <div className="px-5 md:px-8 py-4">
        {drumMode ? (
          // No palco quem aparece é a visão da tela cheia (senão tocariam dois metrônomos).
          !stageMode && (
            <DrumView
              key={activeVersion.id}
              blocks={activeVersion.blocks}
              bpm={activeVersion.bpm}
              timeSignature={activeVersion.timeSignature}
              fontSize={fontSize}
              step={drumStep}
              onStepChange={setDrumStep}
            />
          )
        ) : activeVersion.blocks.map((block) => (
          <ChordBlockView
            key={block.id}
            block={block}
            viewMode={viewMode}
            fontSize={fontSize}
            transposeSemitones={transposeSemitones - capo}
            simplify={simplify}
            onChordClick={setDiagramChord}
          />
        ))}
      </div>

      {/* Playlist prev/next navigation */}
      {inPlaylist && (
        <div className="px-5 md:px-8 pb-8 no-print flex items-center gap-3">
          {prevArr ? (
            <Link
              href={plHref(prevArr.masterSongId)}
              className="flex-1 flex items-center gap-2 px-4 py-3 rounded-xl bg-elevated hover:bg-border text-foreground transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5 text-accent shrink-0" />
              <span className="text-xs font-semibold">Anterior</span>
            </Link>
          ) : (
            <div className="flex-1" />
          )}
          {nextArr ? (
            <Link
              href={plHref(nextArr.masterSongId)}
              className="flex-1 flex items-center justify-end gap-2 px-4 py-3 rounded-xl bg-accent text-white hover:bg-accent/90 transition-colors cursor-pointer"
            >
              <span className="text-xs font-semibold">Próxima</span>
              <ChevronRight className="w-5 h-5 shrink-0" />
            </Link>
          ) : (
            <div className="flex-1" />
          )}
        </div>
      )}
    </div>
  );
}
