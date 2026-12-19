let authClientPromise;

export async function getNeonAuthClient() {
    if (!authClientPromise) {
        authClientPromise = (async () => {
            const response = await fetch("/api/auth/config", {
                credentials: "same-origin",
                headers: { "Accept": "application/json" }
            });
            const config = await response.json().catch(() => ({}));
            if (!response.ok || !config.enabled || !config.auth_url) {
                throw new Error(config.erreur || "Neon Auth n'est pas configuré sur le serveur.");
            }

            // The official Neon SDK handles Better Auth sessions and token refresh.
            const { createAuthClient } = await import("https://esm.sh/@neon/auth@latest");
            return createAuthClient(config.auth_url, {
                fetchOptions: { credentials: "include" }
            });
        })();
    }
    return authClientPromise;
}

export async function getNeonSessionToken(authClient) {
    const result = await authClient.getSession();
    if (result?.error) throw result.error;
    return result?.data?.session?.token || null;
}

export async function callEdusiraAuthEndpoint(authClient, path, payload = {}) {
    const token = await getNeonSessionToken(authClient);
    if (!token) {
        throw new Error("Aucune session Neon active. Connecte-toi à nouveau.");
    }

    const response = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token
        },
        body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(result.erreur || "La vérification du compte EDUSIRA a échoué.");
        error.status = response.status;
        error.code = result.code;
        throw error;
    }
    return result;
}

export async function prepareLegacyAccount(email, password) {
    const response = await fetch("/api/auth/legacy/prepare", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(result.erreur || "Impossible de vérifier l'ancien compte EDUSIRA.");
    }
    return result;
}

export async function bridgeEdusiraProfile(authClient, profile = {}) {
    const token = await getNeonSessionToken(authClient);
    if (!token) throw new Error("Aucune session Neon active. Reconnecte-toi.");

    const response = await fetch("/api/auth/bridge", {
        method: "POST",
        credentials: "same-origin",
        headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token
        },
        body: JSON.stringify(profile)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(result.erreur || "La liaison avec EDUSIRA a échoué.");
        error.code = result.code;
        error.status = response.status;
        throw error;
    }
    return result;
}
