import { type ComponentType, createElement, lazy, useState } from "react";

export type LazyPage<P extends object> = ComponentType<P> & {
  preload: () => Promise<ComponentType<P>>;
};

/**
 * A page whose code loads the first time it is needed. After `preload` has finished, the page
 * renders straight away, so opening it no longer swaps the screen for the loading fallback.
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): LazyPage<P> {
  let loaded: ComponentType<P> | undefined;
  let pending: Promise<ComponentType<P>> | undefined;

  const preload = () => {
    pending ??= load().then(
      (component) => {
        loaded = component;
        return component;
      },
      (error: unknown) => {
        pending = undefined;
        throw error;
      },
    );
    return pending;
  };

  const Lazy = lazy(() => preload().then((component) => ({ default: component })));

  function Page(props: P) {
    // Keep one component type for the life of this mount, so React never remounts the page.
    const [component] = useState<ComponentType<P>>(() => loaded ?? Lazy);
    return createElement(component, props);
  }

  return Object.assign(Page, { preload });
}
