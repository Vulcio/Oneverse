/** A WebAssembly file's address, as Vite gives it. */
declare module "*.wasm?url" {
  const address: string;
  export default address;
}
