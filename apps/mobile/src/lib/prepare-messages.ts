import { fetchConversation, fetchConversations } from "@/lib/api";
import { createPreparedMessages } from "@/lib/prepared-messages";

/** Les messages lus d'avance, pour toute l'app (lib/prepared-messages.ts). */
export const preparedMessages = createPreparedMessages({ inbox: () => fetchConversations(), thread: (id) => fetchConversation(id) });
