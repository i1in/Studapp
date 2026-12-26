export type SurfaceType = 'squircle' | 'circle';

export interface LiquidGlassOptions {
    bezel?: number;      // ширина зоны преломления у края, px
    thickness?: number;  // «толщина» стекла, px (сила эффекта)
    ior?: number;        // коэффициент преломления (1.5 — стекло)
    surface?: SurfaceType;
    specular?: number;   // яркость блика, 0..1
    angle?: number;      // направление света, градусы
    blur?: number;       // blur фона под стеклом, px
    saturate?: number;   // насыщенность преломлённого фона
    samples?: number;    // точек профиля (ограничено 8 битами карты)
    dispersion?: number; // RGB-рефракция: разброс scale по каналам (0 — выкл., 0.05–0.12 — заметнeй)
}

interface ProfileResult {
    values: Float64Array;
    max: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const SURFACES: Record<SurfaceType, (x: number) => number> = {
    squircle: (x) => Math.pow(1 - Math.pow(1 - x, 4), 1 / 4),
    circle: (x) => Math.sqrt(1 - (1 - x) * (1 - x)),
};

export class LiquidGlass {
    static defaults: Required<LiquidGlassOptions> = {
        bezel: 18,
        thickness: 120,
        ior: 1.5,
        surface: 'squircle',
        specular: .4,
        angle: -60,
        blur: 1.5,
        saturate: 1.3,
        samples: 512,
        dispersion: 0.05,
    };

    static supported: boolean =
        typeof navigator !== 'undefined' && /Chrom(e|ium)\//.test(navigator.userAgent);

    private static _count = 0;
    private static _ds: SVGDefsElement | null = null;
    private static _profiles = new Map<string, ProfileResult>();

    public readonly el: HTMLElement;
    public readonly id: string;
    public options: Required<LiquidGlassOptions>;

    private _key = '';
    private _raf = 0;
    private _ro?: ResizeObserver;
    private filter?: SVGFilterElement;
    private feMap?: SVGFEImageElement;
    private feDisps: SVGFEDisplacementMapElement[] = [];
    private _disp = false;
    private feSat?: SVGFEColorMatrixElement;
    private feSpec?: SVGFEImageElement;

    static get defs(): SVGDefsElement {
        if (!LiquidGlass._defs) {
            const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
            svg.setAttribute('width', '0');
            svg.setAttribute('height', '0');
            svg.setAttribute('aria-hidden', 'true');
            svg.setAttribute('style', 'position:absolute;pointer-events:none');
            LiquidGlass._defs = document.createElementNS(SVG_NS, 'defs') as SVGDefsElement;
            svg.append(LiquidGlass._defs);
            document.body.append(svg);
        }
        return LiquidGlass._defs;
    }

    static profile({
        bezel,
        thickness,
        ior,
        samples,
        surface,
    }: Required<Pick<LiquidGlassOptions, 'bezel' | 'thickness' | 'ior' | 'samples' | 'surface'>>): ProfileResult {
        const key = [bezel, thickness, ior, samples, surface].join('|');
        const cached = LiquidGlass._profiles.get(key);
        if (cached) return cached;

        const fn = SURFACES[surface] || SURFACES.squircle;
        const eta = 1 / ior;
        const values = new Float64Array(samples);

        for (let i = 0; i < samples; i++) {
            const x = (i + 0.5) / samples;
            const h = fn(x) * bezel;
            const e = 1e-4;
            const a = Math.max(x - e, 0);
            const b = Math.min(x + e, 1);
            const slope = (fn(b) - fn(a)) / (b - a);
            const m = Math.hypot(slope, 1);
            const cosI = 1 / m;
            const k = 1 - eta * eta * (1 - cosI * cosI);
            const c = eta * cosI - Math.sqrt(k);
            const Ts = c * (-slope / m);
            const Tz = -eta + c / m;
            values[i] = (Ts * (h + thickness)) / -Tz;
        }

        const result: ProfileResult = { values, max: Math.max(...values) || 1 };
        LiquidGlass._profiles.set(key, result);
        return result;
    }

    constructor(el: HTMLElement, options: LiquidGlassOptions = {}) {
        this.el = el;
        this.id = 'lg-' + ++LiquidGlass._count;
        this.options = { ...LiquidGlass.defaults, ...options };

        if (!LiquidGlass.supported) {
            el.classList.add('lg-fallback');
            return;
        }

        this._createFilter();
        this._ro = new ResizeObserver(() => this._schedule());
        this._ro.observe(el);
        this._schedule();
    }

    public update(options: LiquidGlassOptions = {}): void {
        Object.assign(this.options, options);
        if (LiquidGlass.supported) {
            this._schedule();
        }
    }

    public destroy(): void {
        cancelAnimationFrame(this._raf);
        this._ro?.disconnect();
        this.filter?.remove();
        this.el.style.backdropFilter = '';
        (this.el.style as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter = '';
        this.el.classList.remove('lg-fallback');
    }

    private _schedule(): void {
        if (this._raf) return;
        this._raf = requestAnimationFrame(() => {
            this._raf = 0;
            this._render();
        });
    }

    private _createFilter(): void {
        const f = document.createElementNS(SVG_NS, 'filter') as SVGFilterElement;
        f.setAttribute('id', this.id);
        f.setAttribute('filterUnits', 'userSpaceOnUse');
        f.setAttribute('color-interpolation-filters', 'sRGB');
        LiquidGlass.defs.append(f);
        this.filter = f;
        this._buildGraph();
    }

    /** Цепочка фильтра. Без дисперсии — одно смещение; с ней — три (R, G, B) с разным scale. */
    private _buildGraph(): void {
        const f = this.filter;
        if (!f) return;
        const disp = this.options.dispersion > 0;
        this._disp = disp;
        f.replaceChildren();

        const add = <T extends SVGElement>(tag: string, attrs: Record<string, string | number>): T => {
            const n = document.createElementNS(SVG_NS, tag) as T;
            for (const k in attrs) {
                n.setAttribute(k, String(attrs[k]));
            }
            f.append(n);
            return n;
        };
        const displace = (result: string) =>
            add<SVGFEDisplacementMapElement>('feDisplacementMap', {
                in: 'SourceGraphic',
                in2: 'map',
                xChannelSelector: 'R',
                yChannelSelector: 'G',
                result,
            });

        this.feMap = add<SVGFEImageElement>('feImage', { x: 0, y: 0, preserveAspectRatio: 'none', result: 'map' });
        if (!disp) {
            this.feDisps = [displace('refracted')];
        } else {
            // от каждого смещённого изображения оставляем один канал (остальные обнуляем), затем складываем через screen
            const keep = {
                r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
                g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
                b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
            } as const;
            this.feDisps = (['r', 'g', 'b'] as const).map((c) => {
                const d = displace('d' + c);
                add<SVGFEColorMatrixElement>('feColorMatrix', { in: 'd' + c, type: 'matrix', values: keep[c], result: 'c' + c });
                return d;
            });
            add<SVGFEBlendElement>('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' });
            add<SVGFEBlendElement>('feBlend', { in: 'rg', in2: 'cb', mode: 'screen', result: 'refracted' });
        }
        this.feSat = add<SVGFEColorMatrixElement>('feColorMatrix', { in: 'refracted', type: 'saturate', result: 'sat' });
        this.feSpec = add<SVGFEImageElement>('feImage', { x: 0, y: 0, preserveAspectRatio: 'none', result: 'spec' });
        add<SVGFEBlendElement>('feBlend', { in: 'spec', in2: 'sat', mode: 'normal' });
        this._key = '';
    }

    private _radius(w: number, h: number): number {
        const v = getComputedStyle(this.el).borderTopLeftRadius;
        let r = parseFloat(v) || 0;
        if (v.includes('%')) r = (r / 100) * w;
        return Math.min(r, w / 2, h / 2);
    }

    private _render(): void {
        if (this.filter && this.options.dispersion > 0 !== this._disp) this._buildGraph(); // включили/выключили дисперсию
        const { el, options: o, filter, feMap, feSpec, feDisps, feSat } = this;
        if (!filter || !feMap || !feSpec || !feDisps.length || !feSat) return;

        const w = el.offsetWidth;
        const h = el.offsetHeight;
        if (!w || !h) return;

        const radius = this._radius(w, h);
        const bezel = Math.max(1, Math.min(o.bezel, w / 2, h / 2));
        const key = [w, h, radius, bezel, o.thickness, o.ior, o.surface, o.specular, o.angle, o.saturate, o.blur, o.dispersion].join('|');
        if (key === this._key) return;
        this._key = key;

        const { map, spec, max } = this._buildMaps(w, h, radius, bezel);

        filter.setAttribute('x', '0');
        filter.setAttribute('y', '0');
        filter.setAttribute('width', String(w));
        filter.setAttribute('height', String(h));

        for (const fe of [feMap, feSpec]) {
            fe.setAttribute('width', String(w));
            fe.setAttribute('height', String(h));
        }

        feMap.setAttribute('href', map);
        feSpec.setAttribute('href', spec);
        const s = max * 2;
        if (this._disp) {
            // синий преломляется сильнее красного → scale: R меньше, B больше
            const k = o.dispersion;
            [s * (1 - k), s, s * (1 + k)].forEach((v, i) => feDisps[i].setAttribute('scale', v.toFixed(2)));
        } else {
            feDisps[0].setAttribute('scale', s.toFixed(2));
        }
        feSat.setAttribute('values', String(o.saturate));

        const value = (o.blur > 0 ? `blur(${o.blur}px) ` : '') + `url(#${this.id})`;
        el.style.backdropFilter = 'none';
        void el.offsetWidth;
        el.style.backdropFilter = value;
        (el.style as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter = value;
    }

    private _buildMaps(w: number, h: number, r: number, bezel: number): { map: string; spec: string; max: number } {
        const o = this.options;
        const { values, max } = LiquidGlass.profile({ ...o, bezel });
        const N = values.length;

        const mkCanvas = () => {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            return c;
        };

        const mapCanvas = mkCanvas();
        const specCanvas = mkCanvas();
        const mapCtx = mapCanvas.getContext('2d')!;
        const specCtx = specCanvas.getContext('2d')!;

        const mapImg = mapCtx.createImageData(w, h);
        const specImg = specCtx.createImageData(w, h);

        new Uint32Array(mapImg.data.buffer).fill(0xff808080);
        new Uint32Array(specImg.data.buffer).fill(0x00ffffff);

        const md = mapImg.data;
        const sd = specImg.data;

        const hw = w / 2;
        const hh = h / 2;
        // Радиус для поля смещений: не меньше bezel. Если bezel больше радиуса скругления, ближайший край
        // в углу меняется скачком → диагональный шов («грань»). По радиусу R линии уровня остаются гладкими.
        const R = Math.min(Math.max(r, bezel), hw, hh);
        const ang = (o.angle * Math.PI) / 180;
        const Lx = Math.cos(ang);
        const Ly = Math.sin(ang);

        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const px = x + 0.5 - hw;
                const py = y + 0.5 - hh;
                // 1) настоящее расстояние до края фигуры — для блика
                const tx = Math.abs(px) - (hw - r);
                const ty = Math.abs(py) - (hh - r);
                const d = r - (tx > 0 && ty > 0 ? Math.hypot(tx, ty) : Math.max(tx, ty));
                if (d < 0) continue; // вне фигуры

                // 2) расстояние de и нормаль для смещений — по гладкому радиусу R
                const qx = Math.abs(px) - (hw - R);
                const qy = Math.abs(py) - (hh - R);

                let de: number;
                let nx: number;
                let ny: number;

                if (qx > 0 && qy > 0) {
                    const len = Math.hypot(qx, qy);
                    de = R - len;
                    nx = qx / len;
                    ny = qy / len;
                } else {
                    de = R - Math.max(qx, qy);
                    if (qx > qy) {
                        nx = 1;
                        ny = 0;
                    } else {
                        nx = 0;
                        ny = 1;
                    }
                }

                if (de >= bezel) continue; // за зоной bezel
                if (de < 0) de = 0; // «срезанный» угол: максимальное смещение
                if (px < 0) nx = -nx;
                if (py < 0) ny = -ny;

                const fi = (de / bezel) * N - 0.5;
                const i0 = Math.min(Math.max(Math.floor(fi), 0), N - 1);
                const i1 = Math.min(i0 + 1, N - 1);
                const t = Math.min(Math.max(fi - i0, 0), 1);
                const mag = (values[i0] * (1 - t) + values[i1] * t) / max;

                const i = (y * w + x) * 4;
                md[i] = 128 - nx * mag * 127;
                md[i + 1] = 128 - ny * mag * 127;

                const dot = Math.abs(nx * Lx + ny * Ly);
                const sharp = Math.max(0, 1 - d / 2);
                const soft = Math.pow(Math.max(0, 1 - d / (bezel * 0.7)), 3) * 0.3;
                sd[i + 3] = Math.min(1, Math.pow(dot, 1.5) * (sharp + soft) * o.specular) * 255;
            }
        }

        mapCtx.putImageData(mapImg, 0, 0);
        specCtx.putImageData(specImg, 0, 0);

        return { map: mapCanvas.toDataURL(), spec: specCanvas.toDataURL(), max };
    }
}
