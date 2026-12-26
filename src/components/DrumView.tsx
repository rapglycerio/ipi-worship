'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Repeat } from 'lucide-react';
import type { ChordBlock, FontSizePreset } from '@/types';
import Metronome from '@/components/Metronome';
import { DirectionPill, blockTypeLabels, blockTypeStyles } from '@/components/ChordBlockView';

interface DrumViewProps {
  blocks: ChordBlock[];
  bpm: number;
  timeSignature?: string;
  fontSize: FontSizePreset;
  /** Passo atual da música (cada repetição de uma parte conta como um passo). */
  step: number;
  onStepChange: (step: number) => void;
  /** No palco o mapa fica preso no topo e a barra de baixo desce até a borda. */
  stage?: boolean;
}

interface Part {
  block: ChordBlock;
  name: string;
  repeats: number;
  /** Passo em que a parte começa. */
  firstStep: number;
  /** Primeira linha cantada de cada trecho da parte (a "deixa" de entrada). */
  cues: string[];
  /** Últimas palavras cantadas: avisam que a parte está acabando. */
  ending: string | null;
}

const cueFont: Record<FontSizePreset, string> = {
  sm: 'text-xs', md: 'text-sm', lg: 'text-base', xl: 'text-lg', '2xl': 'text-xl',
};
const nameFont: Record<FontSizePreset, string> = {
  sm: 'text-sm', md: 'text-base', lg: 'text-lg', xl: 'text-xl', '2xl': 'text-2xl',
};

/** Fim da frase: é a última palavra que avisa a virada, então ela nunca pode ser cortada. */
function lastWords(line: string): string {
  const words = line.split(' ');
  return words.length > 4 ? `… ${words.slice(-4).join(' ')}` : line;
}

/** Transforma os blocos da cifra nas partes que o baterista acompanha. */
function buildParts(blocks: ChordBlock[]): Part[] {
  const baseName = (b: ChordBlock) => b.label.trim() || blockTypeLabels[b.type] || b.type;
  // Várias "Estrofe" sem número confundem no mapa: numera só elas (nome personalizado
  // fica como está, e refrão com o mesmo nome costuma ser o mesmo refrão).
  const isPlainVerse = (b: ChordBlock) => b.type === 'verse' && baseName(b).toLowerCase() === 'estrofe';
  const verseTotals = new Map<string, number>();
  for (const b of blocks) if (isPlainVerse(b)) verseTotals.set(baseName(b), (verseTotals.get(baseName(b)) ?? 0) + 1);
  const verseSeen = new Map<string, number>();

  let nextStep = 0;
  return blocks.map((block) => {
    let name = baseName(block);
    if (isPlainVerse(block) && (verseTotals.get(name) ?? 0) > 1) {
      const n = (verseSeen.get(name) ?? 0) + 1;
      verseSeen.set(name, n);
      name = `${name} ${n}`;
    }

    const cues: string[] = [];
    let lastLine: string | null = null;
    let sungLines = 0;
    let newSection = true;
    for (const line of block.lines) {
      const lyric = (line.lyrics ?? '').trim().replace(/\s+/g, ' ');
      if (lyric) {
        if (newSection) cues.push(lyric);
        newSection = false;
        lastLine = lyric;
        sungLines++;
      } else if (line.blank || !(line.chords ?? '').trim()) {
        newSection = true;
      }
    }

    const repeats = Math.max(1, block.repeatCount || 1);
    const firstStep = nextStep;
    nextStep += repeats;
    return { block, name, repeats, firstStep, cues, ending: sungLines > 1 && lastLine ? lastWords(lastLine) : null };
  });
}

/**
 * Visão do baterista: andamento, mapa da música e as deixas de cada parte, sem acordes.
 *
 * O app não "ouve" a música: quem avança é o músico, tocando na barra "A seguir",
 * em qualquer parte do mapa, ou por pedal/teclado (← → / PageUp / PageDown).
 */
export default function DrumView({ blocks, bpm, timeSignature, fontSize, step, onStepChange, stage = false }: DrumViewProps) {
  const parts = useMemo(() => buildParts(blocks), [blocks]);
  const [localTs, setLocalTs] = useState('4/4');
  const mapRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const totalSteps = parts.length ? parts[parts.length - 1].firstStep + parts[parts.length - 1].repeats : 0;
  const current = Math.min(step, Math.max(0, totalSteps - 1));
  const partIndexAt = (s: number) => parts.findIndex((p) => s < p.firstStep + p.repeats);
  const currentIdx = partIndexAt(current);
  const hasNext = current < totalSteps - 1;

  const describe = (s: number) => {
    const p = parts[partIndexAt(s)];
    return p.repeats > 1 ? `${p.name} (${s - p.firstStep + 1}ª de ${p.repeats})` : p.name;
  };

  const goTo = (target: number) => {
    if (target < 0 || target >= totalSteps || target === current) return;
    onStepChange(target);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    cardRefs.current[partIndexAt(target)]?.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
  };

  // Mantém a parte atual visível na faixa do mapa (só a faixa rola, não a página).
  useEffect(() => {
    const strip = mapRef.current;
    const chip = strip?.children[currentIdx] as HTMLElement | undefined;
    if (strip && chip) strip.scrollLeft = chip.offsetLeft - (strip.clientWidth - chip.clientWidth) / 2;
  }, [currentIdx]);

  // Pedal vira-página (Bluetooth) e teclado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const delta = e.key === 'ArrowRight' || e.key === 'PageDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 0;
      if (!delta) return;
      e.preventDefault();
      goTo(current + delta);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div>
      {/* Andamento */}
      <section className="p-3 rounded-xl bg-card border border-border no-print" aria-label="Andamento">
        <Metronome
          bpm={bpm}
          timeSignature={timeSignature || localTs}
          large
          // Só dá para trocar quando a música não tem compasso cadastrado.
          onTimeSignatureChange={timeSignature ? undefined : setLocalTs}
        />
      </section>

      {parts.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">Esta música ainda não tem partes cadastradas.</p>
      ) : (
        <>
          {/* Mapa da música */}
          <nav
            aria-label="Mapa da música"
            className={`no-print py-3 ${stage ? 'drum-map--stage sticky z-[5] bg-background' : ''}`}
          >
            <div ref={mapRef} className="action-row relative flex gap-1.5 overflow-x-auto">
              {parts.map((p, i) => (
                <button
                  key={p.block.id}
                  onClick={() => goTo(p.firstStep)}
                  aria-current={i === currentIdx ? 'step' : undefined}
                  className={`h-11 px-3 shrink-0 max-w-48 truncate rounded-lg text-xs font-bold cursor-pointer transition-colors border ${
                    i === currentIdx
                      ? 'bg-foreground text-background border-foreground'
                      : i < currentIdx
                        ? 'bg-transparent text-muted border-border hover:bg-elevated'
                        : 'bg-elevated text-foreground border-transparent hover:bg-border'
                  }`}
                >
                  {p.name}{p.repeats > 1 ? ` ×${p.repeats}` : ''}
                </button>
              ))}
            </div>
          </nav>

          {/* Partes */}
          <ol className="space-y-2">
            {parts.map((p, i) => {
              const isCurrent = i === currentIdx;
              return (
                <li key={p.block.id}>
                  <button
                    ref={(el) => { cardRefs.current[i] = el; }}
                    onClick={() => goTo(p.firstStep)}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`${blockTypeStyles[p.block.type] || 'block-verse'} w-full text-left py-3 pr-3 cursor-pointer ${
                      isCurrent ? 'outline-2 -outline-offset-2 outline-foreground' : ''
                    }`}
                  >
                    <span className="flex items-center gap-2 flex-wrap">
                      <span className={`${nameFont[fontSize]} font-bold text-foreground break-words min-w-0`}>{p.name}</span>
                      {p.repeats > 1 && (
                        <span className="inline-flex items-center gap-1 text-sm font-bold text-foreground">
                          <Repeat className="w-3.5 h-3.5" aria-hidden="true" /> {p.repeats}x
                        </span>
                      )}
                      {p.block.directions.map((d, j) => <DirectionPill key={j} direction={d} />)}
                    </span>
                    {p.cues.length === 0 ? (
                      <span className={`block mt-1 ${cueFont[fontSize]} text-muted`}>Instrumental</span>
                    ) : (
                      p.cues.map((cue, j) => (
                        <span key={j} className={`block mt-1 truncate ${cueFont[fontSize]} text-foreground`}>{cue}</span>
                      ))
                    )}
                    {p.ending && (
                      <span className={`block mt-1 ${cueFont[fontSize]} text-muted`}>
                        <span className="font-semibold">Termina em:</span> {p.ending}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>

          {/* Agora / A seguir — alvo grande, dá para acertar com a baqueta na mão */}
          <div
            className={`autoscroll-bar drum-bar ${stage ? 'autoscroll-bar--stage z-[65]' : 'z-30'} fixed no-print flex items-stretch bg-card border border-border rounded-2xl shadow-lg overflow-hidden`}
          >
            <button
              onClick={() => goTo(current - 1)}
              disabled={current === 0}
              aria-label="Voltar uma parte"
              className="w-14 shrink-0 flex items-center justify-center text-foreground border-r border-border hover:bg-elevated disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              onClick={() => goTo(current + 1)}
              disabled={!hasNext}
              className="flex-1 min-w-0 min-h-16 pl-3 pr-2 py-2 flex items-center gap-2 text-left hover:bg-elevated cursor-pointer disabled:cursor-default transition-colors"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-xs text-muted truncate">Agora: {describe(current)}</span>
                <span className="block text-lg leading-tight font-bold text-foreground line-clamp-2">
                  {hasNext ? `A seguir: ${describe(current + 1)}` : 'Última parte'}
                </span>
              </span>
              {hasNext && <ChevronRight className="w-7 h-7 shrink-0 text-accent" aria-hidden="true" />}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
