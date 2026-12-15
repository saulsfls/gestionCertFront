import { Injectable, computed, signal } from '@angular/core';

export interface User {
  id_user: string;       // ID técnico / externo de EspoCRM (ej. "6a5aa3a7f233bade6")
  username: string;      // Usuario decodificado de espo-user-auth (o alias / id_user)
  espoToken: string;
  displayName?: string;  // Nombre completo opcional si se obtiene desde EspoCRM
}

interface CachedUnlockToken {
  token: string;
  userKey: string;
  expiresAt: number;
}

// Claves reales de EspoCRM
const ESPO_USER_ID_KEY = 'espo-user-lastUserId';
const ESPO_USER_AUTH_KEY = 'espo-user-auth';

// Claves locales en caché (localStorage)
const LOCAL_DISPLAY_NAME_KEY = 'app-local-display-name';
const LOCAL_USER_ALIASES_KEY = 'app-local-user-aliases';
const LOCAL_UNLOCK_TOKEN_KEY = 'app-local-unlock-token';

// Tiempo de vida del token en caché: 4 horas
const UNLOCK_TTL_MS = 4 * 60 * 60 * 1000;

// Contraseña local fija (hardcoded)
const LOCAL_PASSWORD = 'hvtestadmin';

// Mapa base de equivalencias ID EspoCRM -> username en BD (max 30 chars)
const DEFAULT_USER_ALIASES: Record<string, string> = {
  // '6a5aa3a7f233bade6': 'jmontoya',
};

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly _user = signal<User | null>(this.readUserFromStorage());
  private readonly _unlocked = signal<boolean>(this.hasValidUnlockToken());

  readonly user = this._user.asReadonly();
  readonly isLoggedIn = computed(() => this._user() !== null);
  readonly isUnlocked = this._unlocked.asReadonly();

  /** Nombre visible listo para mostrar en componentes/templates. */
  readonly displayName = computed<string>(() => {
    const current = this._user();
    if (!current) return 'Invitado';
    return (
      current.displayName?.trim() ||
      this.resolveAuditUsername(current.username, current.id_user)
    );
  });

  /**
   * Valor seguro y consistente para guardar en `created_by` y `updated_by` (varchar(30))
   * en MariaDB: prioriza el usuario decodificado / alias o el ID directo sin modificar.
   */
  readonly auditUsername = computed<string>(() => {
    const current = this._user();
    if (!current) return 'system';
    return this.resolveAuditUsername(current.username, current.id_user);
  });

  constructor() {
    this.registerStorageSync();
  }

  // USUARIO Y RESOLUCIÓN PARA BD / VISTA

  getUser(): User | null {
    return this._user();
  }

  getToken(): string | null {
    const token = this._user()?.espoToken?.trim();
    return token ? token : null;
  }

  /**
   * Devuelve el usuario decodificado o ID directo (<= 30 caracteres)
   * listo para enviar al backend en `created_by` / `updated_by`.
   */
  getAuditUsername(): string {
    return this.auditUsername();
  }

  /**
   * Devuelve el identificador o ID sin transformaciones artificiales (max 30 chars).
   */
  formatIdToReadableUser(rawId: string | null | undefined): string {
    const clean = (rawId ?? '').trim();
    return clean ? this.sanitizeDbUsername(clean) : 'unknown_user';
  }

  /**
   * Registra una equivalencia entre un ID o usuario de EspoCRM y su valor en BD,
   * actualizando al usuario activo si coincide.
   */
  registerUserAlias(espoId: string, canonicalUsername: string): void {
    const cleanId = espoId.trim();
    const cleanUser = this.sanitizeDbUsername(canonicalUsername);
    if (!cleanId || !cleanUser) return;

    const aliases = this.readAliasesFromStorage();
    aliases[cleanId] = cleanUser;

    try {
      localStorage.setItem(LOCAL_USER_ALIASES_KEY, JSON.stringify(aliases));
    } catch {
      /* noop */
    }

    const current = this._user();
    if (current && (current.id_user === cleanId || current.username === cleanId)) {
      this._user.set({
        ...current,
        username: cleanUser,
      });
    }
  }

  setDisplayName(displayName: string): void {
    const trimmed = displayName.trim();
    const current = this._user();

    try {
      if (trimmed) {
        localStorage.setItem(LOCAL_DISPLAY_NAME_KEY, trimmed);
      } else {
        localStorage.removeItem(LOCAL_DISPLAY_NAME_KEY);
      }
    } catch {
      /* noop */
    }

    if (current) {
      this._user.set({
        ...current,
        displayName: trimmed || undefined,
      });
    }
  }

  hasValidSession(): boolean {
    const stored = this.readUserFromStorage();
    if (stored) {
      if (!this.isSameUser(stored, this._user())) {
        this._user.set(stored);
      }
      this._unlocked.set(this.hasValidUnlockToken());
      return true;
    }

    if (this._user() !== null) {
      this._user.set(null);
    }
    this._unlocked.set(false);
    return false;
  }

  login(): boolean {
    return this.hasValidSession();
  }

  logout(): void {
    try {
      localStorage.removeItem(ESPO_USER_ID_KEY);
      localStorage.removeItem(ESPO_USER_AUTH_KEY);
      localStorage.removeItem(LOCAL_DISPLAY_NAME_KEY);
    } catch {
      /* noop */
    }
    this.clearUnlockToken();
    this._user.set(null);
    this._unlocked.set(false);
  }

  addUser(
    username: string = 'testuser',
    id_user: string = 'test_user',
    espoToken: string = 'c252fdda0142bedc99e277bcb6b90a3f',
    displayName?: string
  ): User {
    const previousUserKey = this.getActiveUserKey();

    const rawId = id_user.trim();
    const rawUsername = username.trim();
    const cleanToken = espoToken.trim();

    const resolvedId = rawId || rawUsername;
    // Conserva el usuario decodificado / proporcionado tal cual (sin prefijo usr_)
    const resolvedUsername = this.resolveAuditUsername(rawUsername, resolvedId);
    const resolvedDisplayName =
      displayName?.trim() || this.readDisplayNameFromStorage() || undefined;

    const user: User = {
      id_user: resolvedId,
      username: resolvedUsername,
      espoToken: cleanToken,
      displayName: resolvedDisplayName,
    };

    try {
      if (user.id_user) {
        localStorage.setItem(ESPO_USER_ID_KEY, user.id_user);
      }
      localStorage.setItem(
        ESPO_USER_AUTH_KEY,
        this.encodeBase64Utf8(`${user.username}:${user.espoToken}`)
      );
      if (resolvedDisplayName) {
        localStorage.setItem(LOCAL_DISPLAY_NAME_KEY, resolvedDisplayName);
      }
    } catch {
      /* noop */
    }

    this._user.set(user);

    const nextUserKey = this.getActiveUserKey();
    if (previousUserKey && previousUserKey !== nextUserKey) {
      this.clearUnlockToken();
    }
    this._unlocked.set(this.hasValidUnlockToken());
    return user;
  }

  clearUser(): void {
    this.logout();
  }

  // CONTRASEÑA LOCAL + TOKEN EN CACHÉ ASOCIADO AL USUARIO

  isSessionUnlocked(): boolean {
    const valid = this.hasValidUnlockToken();
    this._unlocked.set(valid);
    return valid;
  }

  loginWithPassword(password: string): boolean {
    if (!password) return false;

    const activeUserKey = this.getActiveUserKey();
    if (!activeUserKey) {
      this.clearUnlockToken();
      this._unlocked.set(false);
      return false;
    }

    const ok = this.constantTimeEqualStr(password, LOCAL_PASSWORD);
    if (ok) {
      this.saveUnlockToken(activeUserKey, UNLOCK_TTL_MS);
      this._unlocked.set(true);
      return true;
    }

    this.clearUnlockToken();
    this._unlocked.set(false);
    return false;
  }

  lock(): void {
    this.clearUnlockToken();
    this._unlocked.set(false);
  }

  // DECODIFICACIÓN, RESOLUCIÓN Y STORAGE / HELPERS

  /**
   * Decodifica `espo-user-auth` (Base64 con formato `usuario:token`)
   * devolviendo el usuario decodificado sin alterar su valor.
   */
  private decodeEspoAuth(rawAuth: string | null): { username: string; token: string } {
    if (!rawAuth) {
      return { username: '', token: '' };
    }

    try {
      const decoded = this.decodeBase64Utf8(rawAuth.trim());
      const sepIndex = decoded.indexOf(':');
      if (sepIndex !== -1) {
        return {
          username: decoded.slice(0, sepIndex).trim(),
          token: decoded.slice(sepIndex + 1).trim(),
        };
      }
      return {
        username: decoded.trim(),
        token: '',
      };
    } catch {
      return { username: '', token: '' };
    }
  }

  /**
   * Resuelve el nombre a almacenar en BD / mostrar:
   * 1. Alias explícito si existe para `id_user` o `username` decodificado.
   * 2. Usuario decodificado (`rawUsername`) si viene informado.
   * 3. `rawId` sin modificar si no hay `rawUsername`.
   */
  private resolveAuditUsername(rawUsername: string, rawId: string): string {
    const cleanUsername = rawUsername.trim();
    const cleanId = rawId.trim();
    const aliases = this.readAliasesFromStorage();

    if (cleanId && aliases[cleanId]) {
      return this.sanitizeDbUsername(aliases[cleanId]);
    }
    if (cleanUsername && aliases[cleanUsername]) {
      return this.sanitizeDbUsername(aliases[cleanUsername]);
    }

    const chosen = cleanUsername || cleanId;
    return chosen ? this.sanitizeDbUsername(chosen) : 'unknown_user';
  }

  private sanitizeDbUsername(value: string): string {
    return value.trim().slice(0, 30);
  }

  private decodeBase64Utf8(base64: string): string {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  private encodeBase64Utf8(text: string): string {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  private getActiveUserKey(): string | null {
    const current = this._user() ?? this.readUserFromStorage();
    if (!current) return null;

    const id = current.id_user?.trim() ?? '';
    const name = current.username?.trim() ?? '';

    if (id && name && id !== name) {
      return `${id}::${name}`;
    }
    return id || name || null;
  }

  private isSameUser(a: User | null, b: User | null): boolean {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return (
      a.id_user === b.id_user &&
      a.username === b.username &&
      a.espoToken === b.espoToken &&
      a.displayName === b.displayName
    );
  }

  private registerStorageSync(): void {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }

    window.addEventListener('storage', (event: StorageEvent) => {
      if (
        event.key === ESPO_USER_ID_KEY ||
        event.key === ESPO_USER_AUTH_KEY ||
        event.key === LOCAL_DISPLAY_NAME_KEY ||
        event.key === LOCAL_USER_ALIASES_KEY ||
        event.key === LOCAL_UNLOCK_TOKEN_KEY ||
        event.key === null
      ) {
        const nextUser = this.readUserFromStorage();
        if (!this.isSameUser(nextUser, this._user())) {
          this._user.set(nextUser);
        }
        this._unlocked.set(this.hasValidUnlockToken());
      }
    });
  }

  private saveUnlockToken(userKey: string, ttlMs: number): void {
    try {
      const payload: CachedUnlockToken = {
        token: this.generateRandomToken(),
        userKey,
        expiresAt: Date.now() + ttlMs,
      };
      localStorage.setItem(LOCAL_UNLOCK_TOKEN_KEY, JSON.stringify(payload));
    } catch {
      /* noop */
    }
  }

  private clearUnlockToken(): void {
    try {
      localStorage.removeItem(LOCAL_UNLOCK_TOKEN_KEY);
    } catch {
      /* noop */
    }
  }

  private hasValidUnlockToken(): boolean {
    try {
      const activeUserKey = this.getActiveUserKey();
      if (!activeUserKey) {
        this.clearUnlockToken();
        return false;
      }

      const raw = localStorage.getItem(LOCAL_UNLOCK_TOKEN_KEY);
      if (!raw) return false;

      const parsed = JSON.parse(raw) as Partial<CachedUnlockToken>;
      if (typeof parsed.token !== 'string' || !parsed.token) {
        this.clearUnlockToken();
        return false;
      }
      if (typeof parsed.userKey !== 'string' || parsed.userKey !== activeUserKey) {
        this.clearUnlockToken();
        return false;
      }
      if (typeof parsed.expiresAt !== 'number' || Date.now() >= parsed.expiresAt) {
        this.clearUnlockToken();
        return false;
      }

      return true;
    } catch {
      this.clearUnlockToken();
      return false;
    }
  }

  private generateRandomToken(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }

  private readAliasesFromStorage(): Record<string, string> {
    try {
      const raw = localStorage.getItem(LOCAL_USER_ALIASES_KEY);
      if (!raw) return { ...DEFAULT_USER_ALIASES };
      const parsed = JSON.parse(raw) as Record<string, string>;
      return { ...DEFAULT_USER_ALIASES, ...parsed };
    } catch {
      return { ...DEFAULT_USER_ALIASES };
    }
  }

  private readDisplayNameFromStorage(): string | undefined {
    try {
      const value = localStorage.getItem(LOCAL_DISPLAY_NAME_KEY)?.trim();
      return value || undefined;
    } catch {
      return undefined;
    }
  }

  private readUserFromStorage(): User | null {
    try {
      const rawAuth = localStorage.getItem(ESPO_USER_AUTH_KEY);
      const rawId = localStorage.getItem(ESPO_USER_ID_KEY);
      const displayName = this.readDisplayNameFromStorage();
      if (!rawAuth && !rawId) return null;

      const { username: decodedUsername, token } = this.decodeEspoAuth(rawAuth);
      const id_user = (rawId?.trim() || decodedUsername).trim();
      if (!id_user && !decodedUsername && !token) return null;

      // Almacena el usuario decodificado tal cual (o id_user sin modificar si no hubo username)
      const username = this.resolveAuditUsername(decodedUsername, id_user);

      return {
        id_user,
        username,
        espoToken: token,
        displayName,
      };
    } catch {
      return this._user();
    }
  }

  private constantTimeEqualStr(a: string, b: string): boolean {
    const len = Math.max(a.length, b.length);
    let diff = a.length ^ b.length;
    for (let i = 0; i < len; i++) {
      diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    }
    return diff === 0;
  }
}
