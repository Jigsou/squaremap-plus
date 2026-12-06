import { S } from "../Squaremap.js";

export function getAdminPassword() {
    return S.sidebar?.features?.adminPassword || "";
}

export function isAdminLoggedIn() {
    return Boolean(S.sidebar?.features?.isAdmin && S.sidebar?.features?.adminPassword);
}
