/**
 * Mirrors VS Code's vscode.SecretStorage shape (get/store/delete) so the real
 * implementation is a one-line pass-through once extension.ts wires it up,
 * while staying testable without the real `vscode` module.
 */
export interface SecretStore {
  get(key: string): Promise<string | undefined>;
  store(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}
