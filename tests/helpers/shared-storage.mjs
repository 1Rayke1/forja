/* Armazenamento compartilhado entre janelas jsdom, com a mesma superfície do
   localStorage/sessionStorage do navegador (inclusive Object.keys(storage),
   usado pela fila por aba). Só existe em testes: permite manter duas abas
   abertas ao mesmo tempo, como um navegador faz. */
export function createSharedStorage() {
  const data = new Map();
  const methods = {
    getItem: (key) => {
      const value = data.get(String(key));
      return value === undefined ? null : value;
    },
    setItem: (key, value) => {
      data.set(String(key), String(value));
    },
    removeItem: (key) => {
      data.delete(String(key));
    },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
  };
  const isMethod = (prop) => Object.hasOwn(methods, prop);
  return new Proxy(Object.create(null), {
    get(_, prop) {
      if (prop === 'length') return data.size;
      if (isMethod(prop)) return methods[prop];
      return typeof prop === 'string' && data.has(prop) ? data.get(prop) : undefined;
    },
    has(_, prop) {
      return prop === 'length' || isMethod(prop) || (typeof prop === 'string' && data.has(prop));
    },
    ownKeys() {
      return [...data.keys()];
    },
    getOwnPropertyDescriptor(_, prop) {
      return data.has(prop) ? { value: data.get(prop), enumerable: true, configurable: true, writable: true } : undefined;
    },
    set(_, prop, value) {
      data.set(String(prop), String(value));
      return true;
    },
    deleteProperty(_, prop) {
      data.delete(String(prop));
      return true;
    },
  });
}
