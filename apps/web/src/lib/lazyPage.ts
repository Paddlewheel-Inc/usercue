import { type ComponentType, createElement, lazy, useState } from "react";

export type LazyPage<P extends object> = ComponentType<P> & {
  preload: () => Promise<ComponentType<P>>;
};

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
    const [component] = useState<ComponentType<P>>(() => loaded ?? Lazy);
    return createElement(component, props);
  }

  return Object.assign(Page, { preload });
}
