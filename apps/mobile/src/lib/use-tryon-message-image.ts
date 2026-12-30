import { useEffect, useState } from "react";
import { fetchTryonMessageImage } from "./api";
import { useAuth } from "./auth-context";
import { tryonImages } from "./tryon-message-image";

const inConversations = tryonImages((messageId) => fetchTryonMessageImage(messageId));
const inModeration = tryonImages((messageId) => fetchTryonMessageImage(messageId, true));

/** L'image d'un essai envoyé (components/tryon-message-image.tsx). `failed` : pas lue (réseau, image effacée) ; `retry` la redemande. */
export function useTryonMessageImage(messageId: string, moderation: boolean): { image: string | null; failed: boolean; retry: () => void } {
  const { session } = useAuth();
  const owner = session?.user.id ?? null;
  const images = moderation ? inModeration : inConversations;
  const [image, setImage] = useState(() => images.kept(owner, messageId));
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    let alive = true;
    images.load(owner, messageId).then(
      (read) => {
        if (alive) setImage(read);
      },
      () => {
        if (alive) setFailed(true);
      }
    );
    return () => {
      alive = false;
    };
  }, [owner, messageId, asked]);

  return {
    image,
    failed,
    retry: () => {
      setFailed(false);
      setAsked((count) => count + 1);
    },
  };
}
