import { useEffect } from "react";
import { useRouter } from "expo-router";

// L'ancienne place du « + » de la barre du bas (l'onglet « publish »). Croquis 53 et 54 (validés par le fondateur le
// 16 décembre 2026) : la barre n'a plus de « + » (Messages y prend la place du milieu) et l'on publie depuis le Fil (le
// « + » en haut à droite ouvre directement « Nouvelle publication »). L'adresse « /publish » reste pour les anciens liens
// (un favori sur le site, une ancienne version de l'app) : elle ouvre « Nouvelle publication », comme avant.
export default function PublishRedirectScreen() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/post-item/new");
  }, [router]);

  return null;
}
