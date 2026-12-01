
import { supabase } from "./supabase";

const COMMON_PASSWORDS = new Set([
  "password1234",
  "qwertyop12",
  "123456789012",
  "letmein12345",
  "thepack12345",
]);

export const PASSWORD_MIN = 12;
export const TERMS_VERSION = "1.0";

type AuthResult = {
  ok: boolean;
  error?: string;
};

function validateEmail(email: string): AuthResult {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return {
      ok: false,
      error: "That email doesn't look right.",
    };
  }

  return { ok: true };
}

function authRedirect(): string {
  return `${window.location.origin}/home`;
}

export function checkPassword(password: string): AuthResult {
  if (password.length < PASSWORD_MIN) {
    return {
      ok: false,
      error: `Passwords need at least ${PASSWORD_MIN} characters.`,
    };
  }

  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return {
      ok: false,
      error: "That password is too common. Choose another.",
    };
  }

  return { ok: true };
}

export function passwordStrength(
  password: string
): "Weak" | "OK" | "Strong" {
  if (!checkPassword(password).ok) return "Weak";

  const variety = [
    /[a-z]/,
    /[A-Z]/,
    /\d/,
    /[^a-zA-Z0-9]/,
  ].filter((r) => r.test(password)).length;

  return password.length >= 16 && variety >= 3
    ? "Strong"
    : "OK";
}

export async function ensureListenerAccountType(): Promise<AuthResult> {
  console.log("[Account] Checking authenticated user");

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    console.error("[Account] Authentication failed", {
      message: userError?.message ?? "No authenticated user",
    });

    return {
      ok: false,
      error: userError?.message ?? "No authenticated user found.",
    };
  }

  console.log("[Account] Authenticated user found");

  const { data: existing, error: lookupError } = await supabase
    .from("account_type")
    .select("user_id, account_type")
    .eq("user_id", user.id)
    .maybeSingle();

  if (lookupError) {
    console.error("[Account] Lookup failed", {
      message: lookupError.message,
      code: lookupError.code,
    });

    return { ok: false, error: lookupError.message };
  }

  if (existing) {
    console.log("[Account] Existing account type", {
      accountType: existing.account_type,
    });

    if (existing.account_type === "listener") {
      return { ok: true };
    }

    return {
      ok: false,
      error: "This user already has a different account type.",
    };
  }

  console.log("[Account] Inserting listener account type");

  const { error: insertError } = await supabase
    .from("account_type")
    .insert({
      user_id: user.id,
      account_type: "listener",
    });

  if (insertError) {
    console.error("[Account] Insert failed", {
      message: insertError.message,
      code: insertError.code,
      details: insertError.details,
    });

    return { ok: false, error: insertError.message };
  }

  console.log("[Account] Listener account type inserted successfully");

  return { ok: true };
}

export async function requestEmailLink(
  email: string
): Promise<AuthResult> {
  const validation = validateEmail(email);

  if (!validation.ok) {
    console.warn("[Auth] Email validation failed");
    return validation;
  }

  console.log("[Auth] Requesting magic link");

  const { data, error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: {
      emailRedirectTo: authRedirect(),
      data: {
        account_type: "listener",
      },
    },
  });

  if (error) {
    console.error("[Auth] Magic link failed", {
      message: error.message,
      status: error.status,
      code: error.code,
    });

    return { ok: false, error: error.message };
  }

  console.log("[Auth] Magic link request accepted", {
    hasUser: Boolean(data.user),
    hasSession: Boolean(data.session),
  });

  return { ok: true };
}

export async function signInWithPassword(
  email: string,
  password: string
): Promise<AuthResult> {
  const validation = validateEmail(email);
  if (!validation.ok) return validation;

  console.log("[Auth] Attempting password sign-in");

  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) {
    console.error("[Auth] Password sign-in failed", {
      message: error.message,
      status: error.status,
      code: error.code,
    });

    return { ok: false, error: error.message };
  }

  console.log("[Auth] Password sign-in successful");

  return { ok: true };
}

export async function signUpListener(
  email: string,
  password?: string
): Promise<AuthResult> {
  const validation = validateEmail(email);
  if (!validation.ok) return validation;

  if (password === undefined) {
    return requestEmailLink(email);
  }

  const passwordValidation = checkPassword(password);
  if (!passwordValidation.ok) return passwordValidation;

  console.log("[Auth] Requesting password signup");

  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      emailRedirectTo: authRedirect(),
      data: {
        account_type: "listener",
      },
    },
  });

  if (error) {
    console.error("[Auth] Password signup failed", {
      message: error.message,
      status: error.status,
      code: error.code,
    });

    return { ok: false, error: error.message };
  }

  console.log("[Auth] Password signup accepted", {
    hasUser: Boolean(data.user),
    hasSession: Boolean(data.session),
  });

  if (data.session && data.user) {
    return ensureListenerAccountType();
  }

  console.log("[Auth] Awaiting email confirmation or sign-in");

  return { ok: true };
}

export async function requestPasswordReset(
  email: string
): Promise<AuthResult> {
  const validation = validateEmail(email);
  if (!validation.ok) return validation;

  console.log("[Auth] Requesting password reset");

  const { error } = await supabase.auth.resetPasswordForEmail(
    email.trim(),
    {
      redirectTo: authRedirect(),
    }
  );

  if (error) {
    console.error("[Auth] Password reset request failed", {
      message: error.message,
      status: error.status,
      code: error.code,
    });

    return { ok: false, error: error.message };
  }

  console.log("[Auth] Password reset request accepted");

  return { ok: true };
}

export function checkNewPassword(
  password: string,
  confirm: string
): AuthResult {
  const validation = checkPassword(password);
  if (!validation.ok) return validation;

  return password === confirm
    ? validation
    : { ok: false, error: "The two passwords don't match." };
}

export const validatePostcode = (value: string) =>
  value.trim() === "" || /^\d{4}$/.test(value.trim());

export const validateOtp = (code: string) =>
  /^\d{6}$/.test(code);

export function validateAbn(value: string): boolean {
  const abn = value.replace(/\s/g, "");
  if (!/^\d{11}$/.test(abn)) return false;

  const d = [...abn].map(
    (c, i) => Number(c) - (i === 0 ? 1 : 0)
  );

  const w = [10, 1, 3, 5, 7, 9, 13, 15, 17, 19, 23];

  return d.reduce(
    (s, x, i) => s + x * (w[i] ?? 0),
    0
  ) % 89 === 0;
}
