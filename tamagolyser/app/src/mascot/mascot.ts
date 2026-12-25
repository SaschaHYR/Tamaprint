export type MascotState = 'idle' | 'scanning' | 'eating' | 'refusing' | 'questioning' | 'evolving' | 'sleeping';

const mascotEl = () => document.getElementById('mascot')!;
const bubbleEl = () => document.getElementById('bubble')!;

let currentState: MascotState = 'idle';
let evolveTimer = 0;

export function setState(state: MascotState, message?: string): void {
  const el = mascotEl();
  el.className = state;
  currentState = state;

  const bubble = bubbleEl();
  if (message) {
    bubble.textContent = message;
    bubble.classList.remove('hidden');
  } else {
    bubble.classList.add('hidden');
  }

  // Auto-return to idle after transient states
  if (state === 'eating' || state === 'evolving') {
    clearTimeout(evolveTimer);
    evolveTimer = window.setTimeout(() => {
      if (currentState === state) setState('idle');
    }, state === 'evolving' ? 2500 : 1200);
  }
}

export function greet(t: (k: string) => string): void {
  setState('idle', t('mascot.greeting'));
}

export function startScan(t: (k: string) => string): void {
  setState('scanning', t('mascot.scanning'));
}

export function eatFile(t: (k: string) => string): void {
  setState('eating', t('mascot.eating'));
}

export function refuseFile(t: (k: string) => string): void {
  setState('refusing', t('mascot.refusing'));
}

export function askType(t: (k: string) => string): void {
  setState('questioning', t('mascot.questioning'));
}

export function evolve(level: number, t: (k: string) => string): void {
  setState('evolving', t('mascot.evolving').replace('{level}', String(level)));
}

export function showSleeping(): void {
  setState('sleeping');
}
