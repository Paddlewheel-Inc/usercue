interface CredentialDescriptorJSON {
  id: string;
  type: string;
  transports?: string[];
}

export interface CreationOptionsJSON {
  rp: { id?: string; name: string };
  user: { id: string; name: string; displayName: string };
  challenge: string;
  pubKeyCredParams: { type: string; alg: number }[];
  timeout?: number;
  excludeCredentials?: CredentialDescriptorJSON[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

export interface RequestOptionsJSON {
  challenge: string;
  timeout?: number;
  rpId?: string;
  allowCredentials?: CredentialDescriptorJSON[];
  userVerification?: UserVerificationRequirement;
}

function toBytes(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "="));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function toText(buffer: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function descriptors(list: CredentialDescriptorJSON[] | undefined) {
  return list?.map((item) => ({
    id: toBytes(item.id),
    type: "public-key" as const,
    transports: item.transports?.filter((t): t is AuthenticatorTransport =>
      ["ble", "hybrid", "internal", "nfc", "usb"].includes(t),
    ),
  }));
}

export function passkeysSupported() {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

export class PasskeyCancelled extends Error {
  constructor() {
    super("Passkey request cancelled.");
  }
}

export function shownError(error: Error | null) {
  return error instanceof PasskeyCancelled ? null : error;
}

function friendlyError(error: unknown): Error {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "AbortError") {
      return new PasskeyCancelled();
    }
    if (error.name === "InvalidStateError") {
      return new Error("This device already has a passkey for your account.");
    }
    if (error.name === "SecurityError") {
      return new Error("Passkeys only work on this workspace's main web address, over HTTPS.");
    }
  }
  return new Error("Your browser couldn't use a passkey. Try again or use another device.");
}

export async function createPasskey(options: CreationOptionsJSON) {
  let credential: Credential | null;
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: toBytes(options.challenge),
        user: { ...options.user, id: toBytes(options.user.id) },
        excludeCredentials: descriptors(options.excludeCredentials),
        pubKeyCredParams: options.pubKeyCredParams.map(({ alg }) => ({ type: "public-key", alg })),
      },
    });
  } catch (error) {
    throw friendlyError(error);
  }
  if (!(credential instanceof PublicKeyCredential)) throw new PasskeyCancelled();
  const response = credential.response;
  if (!(response instanceof AuthenticatorAttestationResponse)) throw new PasskeyCancelled();
  return {
    id: credential.id,
    rawId: toText(credential.rawId),
    type: "public-key" as const,
    authenticatorAttachment: attachment(credential.authenticatorAttachment),
    response: {
      clientDataJSON: toText(response.clientDataJSON),
      attestationObject: toText(response.attestationObject),
      transports: response.getTransports?.() ?? [],
    },
  };
}

export async function getPasskey(options: RequestOptionsJSON) {
  let credential: Credential | null;
  try {
    credential = await navigator.credentials.get({
      publicKey: {
        ...options,
        challenge: toBytes(options.challenge),
        allowCredentials: descriptors(options.allowCredentials),
      },
    });
  } catch (error) {
    throw friendlyError(error);
  }
  if (!(credential instanceof PublicKeyCredential)) throw new PasskeyCancelled();
  const response = credential.response;
  if (!(response instanceof AuthenticatorAssertionResponse)) throw new PasskeyCancelled();
  return {
    id: credential.id,
    rawId: toText(credential.rawId),
    type: "public-key" as const,
    authenticatorAttachment: attachment(credential.authenticatorAttachment),
    response: {
      clientDataJSON: toText(response.clientDataJSON),
      authenticatorData: toText(response.authenticatorData),
      signature: toText(response.signature),
      userHandle: response.userHandle ? toText(response.userHandle) : undefined,
    },
  };
}

function attachment(value: string | null): "platform" | "cross-platform" | undefined {
  return value === "platform" || value === "cross-platform" ? value : undefined;
}
