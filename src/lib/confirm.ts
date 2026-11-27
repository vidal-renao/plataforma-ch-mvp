import { confirmDocument } from "@/services/verification/confirm-document";
import { serviceKey } from "./supabase/admin";
import { publicConfig } from "./supabase/config";

export const confirmOwnDocument = (userToken: string, documentId: string) => {
  const { url, anonKey } = publicConfig();
  return confirmDocument({ apiUrl: url, anonKey, serviceKey: serviceKey(), userToken, documentId });
};
