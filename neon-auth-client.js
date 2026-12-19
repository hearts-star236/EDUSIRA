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
            const { createAuthClient } = await import("https://esm.sh/@neon/neon-js@latest/auth");
            return createAuthClient(config.auth_url);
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
