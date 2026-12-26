import React, { useEffect, useRef } from 'react';
import { LiquidGlass, LiquidGlassOptions } from '../hooks/glass/liquidDisplacementMap';

export function useLiquidGlass<T extends HTMLElement = HTMLDivElement>(
  options: LiquidGlassOptions = {}
) {
  const ref = useRef<T | null>(null);
  const instanceRef = useRef<LiquidGlass | null>(null);

  // Инициализация при монтировании и очистка при размонтировании
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const glass = new LiquidGlass(el, options);
    instanceRef.current = glass;

    return () => {
      glass.destroy();
      instanceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Плавное обновление параметров при изменении пропсов без пересоздания фильтра
  useEffect(() => {
    instanceRef.current?.update(options);
  }, [
    options.bezel,
    options.thickness,
    options.ior,
    options.surface,
    options.specular,
    options.angle,
    options.blur,
    options.saturate,
    options.samples,
  ]);

  return ref;
}

interface LiquidGlassBoxProps extends React.HTMLAttributes<HTMLDivElement> {
  glassOptions?: LiquidGlassOptions;
  children?: React.ReactNode;
}

export const LiquidGlassBox = React.forwardRef<HTMLDivElement, LiquidGlassBoxProps>(
  ({ glassOptions, children, className = '', style, ...rest }, forwardedRef) => {
    const glassRef = useLiquidGlass<HTMLDivElement>(glassOptions);

    const setRef = (node: HTMLDivElement | null) => {
      glassRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    };

    return (
      <div
        ref={setRef}
        className={className}
        style={{
          backgroundColor: 'rgba(var(--background-rgb), .8)',
          borderRadius: 'var(--border-radius)',
          ...style,
        }}
        {...rest}
      >
        {children}
      </div>
    );
  }
);
