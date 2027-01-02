// Essayage virtuel, mode « Miroir » : ses propres textes (croquis du 30 décembre 2026, écrans « preselection », « mcompte »,
// « direct », « fini »). Lus par tryonLiveText.mirror. L'anglais : tryon-mirror-en.ts, mêmes clés.
export const tryonMirrorFr = {
  acceptAndTurnOn: "Accepter et allumer",
  turnOn: "Allumer le miroir",
  turnOnAgain: "Rallumer le miroir",
  /** En haut de l'écran tant que l'image modifiée est là, et gravée au bas de chaque photo. */
  modified: "Image modifiée par IA",
  /** Les pièces de la cabine. */
  tray: {
    count: (count: number, max: number) => `${count} pièce${count > 1 ? "s" : ""} sur ${max}`,
    label: "Pièces de votre cabine",
    add: "Ajouter une pièce",
    /** Une pièce préparée, touchée : la feuille où l'on en ajoute et en retire. */
    change: "Changer les pièces",
    title: "Dans votre cabine",
    body: (max: number) => `Touchez une pièce pour l'ajouter ou la retirer. ${max} au maximum.`,
    results: "De cette recherche",
    wishes: "De vos Envies",
    empty: "Gardez des pièces dans vos Envies : vous pourrez les essayer ici, l'une après l'autre.",
    failed: "Vos Envies n'ont pas pu être lues.",
    full: (max: number) => `${max} pièces au maximum. Retirez-en une d'abord.`,
    last: "Il faut au moins une pièce dans la cabine.",
    done: "C'est prêt",
  },
  countdown: {
    advice: "Posez l'iPhone et reculez",
    /** Dit par VoiceOver au départ du minuteur. */
    spoken: "Le miroir s'allume dans 5 secondes. Posez l'iPhone et reculez.",
  },
  live: {
    lighting: "Le miroir s'allume…",
    /** Dit pendant l'allumage quand le serveur accorde moins que le temps du mois. */
    cap: (time: string) => `Il restera allumé ${time} au plus.`,
    on: "Le miroir est allumé.",
    turnOff: "Éteindre",
    /** Le temps lu par VoiceOver, et le message court quand il reste une minute, puis dix secondes. */
    soon: (time: string) => `Le miroir s'éteint dans ${time}`,
    you: "Vous, dans le miroir",
    wear: "Essayer cette pièce",
    changing: "La pièce change…",
    takePicture: "Prendre une photo",
    kept: "Photo gardée",
    full: (max: number) => `Vous avez déjà ${max} photos. Éteignez le miroir pour faire votre choix.`,
    failed: "La photo n'a pas pu être prise. Réessayez.",
  },
  /** Le miroir s'est éteint sans qu'on l'ait demandé. Chaque phrase se lit aussi seule, au-dessus des photos. */
  ended: {
    title: "Le miroir s'est éteint",
    time: (time: string) => `Le miroir s'éteint de lui-même au bout de ${time}. Vous pouvez le rallumer.`,
    away: "Le miroir s'éteint dès que vous quittez l'app. Vous pouvez le rallumer.",
    lost: "La connexion s'est coupée. Vérifiez votre réseau, puis rallumez le miroir.",
  },
  /** Il ne s'est pas allumé. */
  dark: {
    title: "Le miroir reste éteint",
    link: "La connexion n'a pas pu se faire. Vérifiez votre réseau, puis réessayez.",
    camera: "L'appareil photo ne répond pas. Fermez les autres apps qui s'en servent, puis réessayez.",
    /** Accordé par le serveur mais jamais ouvert, un direct peut tout de même être compté. */
    counted: (time: string, seconds: number) => `${time} ${seconds === 60 || seconds <= 1 ? "a tout de même été décomptée" : "ont tout de même été décomptées"}.`,
  },
  done: {
    which: "Laquelle gardez-vous ?",
    modified: "Images modifiées par IA",
    /** `time` : « 2 min 10 s » ; `seconds` : le même temps, pour l'accord. */
    used: (time: string, seconds: number) => `${time} utilisée${seconds === 60 || seconds <= 1 ? "" : "s"}`,
    see: "Revoir mes photos",
    /** Des photos à l'écran où l'on prépare les pièces, avant de rallumer. */
    again: "Revenir au miroir",
    picture: (name: string, index: number, count: number) => `Photo ${index} sur ${count}. ${name}. Image modifiée par IA.`,
    choose: "Choisir cette photo",
    removeTitle: "Supprimer cette photo ?",
  },
  leave: {
    title: "Quitter vos photos ?",
    body: "Vous ne pourrez pas les retrouver : enregistrez d'abord celles que vous voulez.",
    confirm: "Quitter",
  },
} as const;
