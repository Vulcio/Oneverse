/* A file's address in the built app, as Vite gives it. */
declare module "*.wasm?url" {
  const url: string;
  export default url;
}
