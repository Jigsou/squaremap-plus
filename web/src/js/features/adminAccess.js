import { S } from "../Squaremap.js";

export function getAdminPassword() {
    return S.sidebar?.features?.admin?.adminPassword || "";
}

export function isAdminLoggedIn() {
    return Boolean(S.sidebar?.features?.admin?.isAdmin && S.sidebar?.features?.admin?.adminPassword);
}
