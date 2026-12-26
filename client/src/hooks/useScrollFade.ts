import { useEffect, type RefObject } from 'react';

function getScrollParent(el: HTMLElement): HTMLElement | Window {
    let p = el.parentElement;
    while (p) {
        const oy = getComputedStyle(p).overflowY;
        if (oy === 'auto' || oy === 'scroll') return p;
        p = p.parentElement;
    }
    return window;
}

/** Пишет в el.style --p (0..1): прогресс прокрутки на дистанции distance (px). */
export function useScrollFade(
    ref: RefObject<HTMLElement | null>,
    enabled: boolean,
    distance = 240,
) {
    useEffect(() => {
        const el = ref.current;
        if (!enabled || !el) return;

        const parent = getScrollParent(el);
        let raf = 0;

        const update = () => {
            raf = 0;
            const top = parent instanceof Window ? window.scrollY : parent.scrollTop;
            el.style.setProperty('--p', String(Math.min(1, Math.max(0, top / distance))));
        };
        const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };

        update();
        parent.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            parent.removeEventListener('scroll', onScroll);
            cancelAnimationFrame(raf);
        };
    }, [ref, enabled, distance]);
}