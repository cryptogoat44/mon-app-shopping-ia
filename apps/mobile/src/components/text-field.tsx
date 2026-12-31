import { useState, type Ref } from "react";
import { Platform, Pressable, Text, TextInput, View, useWindowDimensions, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { t } from "@/i18n";
import { ErrorMessage } from "@/components/error-message";
import { FieldSilk } from "@/components/silk";
import { useInSheet } from "@/lib/in-sheet";
import { useOnWater } from "@/lib/on-water";
import { contentWidth, textFieldMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { color, font, getActiveScheme, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// LE champ de saisie de l'app (charte d'homogénéité, règles R8 et R28 ; décision du fondateur du 16 décembre 2026 :
// « une application homogène, élégante… Je ne veux que tu rates aucun endroit »). C'est le champ des écrans de
// connexion (build 11, croquis 9 et 13 « Connexion », validés le 14 décembre 2026), rendu commun à tous les écrans :
// - plein, en capsule (52 pt de haut au moins), sans bord au repos ; sur plusieurs lignes, un arrondi doux de 18 ;
//   touché, son bord passe à l'encre ; une erreur : son bord et sa phrase, juste sous lui, dans la couleur d'erreur, annoncée par VoiceOver ;
// - le libellé sert d'indication dans le champ vide et reste son nom pour VoiceOver ; dans un écran dont les champs sont
//   DÉJÀ remplis (« Modifier le profil »), `labelAbove` l'écrit au-dessus : sans lui, rien ne dit ce qu'est chaque valeur ;
// - sur plusieurs lignes (`multiline`), il grandit avec le texte, depuis la même hauteur ;
// - le clavier suit le thème de l'app, pas celui du téléphone (croquis 9 : clavier sombre en thème sombre) ;
// - clavier, remplissage automatique, majuscules et correction viennent de l'écran (tests/champs-de-saisie.test.ts les
//   relit champ par champ) ; « Suivant » va au champ suivant (`inputRef` + `onSubmitEditing`), le dernier envoie.
// `AuthField` (components/auth-form.tsx) est ce même champ, sous son ancien nom.

/** L'œil : ouvert pour « Afficher », barré pour « Masquer ». */
function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" stroke={color.acier} strokeWidth={1.4} />
      <Circle cx={12} cy={12} r={3} stroke={color.acier} strokeWidth={1.4} />
      {crossed ? <Path d="M4 4l16 16" stroke={color.acier} strokeWidth={1.4} strokeLinecap="round" /> : null}
    </Svg>
  );
}

export type TextFieldProps = Omit<TextInputProps, "style" | "placeholder" | "placeholderTextColor" | "accessibilityLabel" | "secureTextEntry"> & {
  /** Le libellé : écrit dans le champ vide, et nom du champ pour VoiceOver. */
  label: string;
  /** Le libellé écrit AU-DESSUS du champ (écrans déjà remplis), plus dedans. VoiceOver ne l'entend qu'une fois. Entre
   * deux champs, l'écran laisse 20 (`containerStyle`). */
  labelAbove?: boolean;
  /** Mot de passe : caché, avec l'œil pour le relire (« Afficher » / « Masquer », 44 pt). */
  secure?: boolean;
  inputRef?: Ref<TextInput>;
  /** L'erreur de CE champ (R28 : à côté de lui) : bord et phrase dans la couleur d'erreur, sous le champ. Le texte
   * tapé reste. */
  error?: string | null;
  /** Le texte posé sur la page (la légende d'une publication) : ni fond, ni bord, ni marge sur les côtés. */
  bare?: boolean;
  /** Ce qu'il y a dessous : `block`, un bloc blanc (un gris plus marqué, qui se voit aussi la nuit) ; `groups`, la page
   * des Réglages (le champ y prend la couleur des blocs). */
  ground?: "page" | "groups" | "block";
  /** Un champ où l'on écrit tout un message (« Nous écrire ») : 150 pt de haut dès le départ, puis il grandit avec le texte. */
  tall?: boolean;
  /** L'écran écrit déjà la consigne juste au-dessus du champ : le libellé n'est plus que pour VoiceOver. */
  labelHidden?: boolean;
  /** Placement seulement (marges) : l'aspect est celui du champ commun. */
  containerStyle?: StyleProp<ViewStyle>;
};

const TALL_FIELD = 150;

/** Un champ plein, en capsule (52 pt de haut au moins ; 18 d'arrondi sur plusieurs lignes) ; touché, son bord passe à
 * l'encre. Les réglages de remplissage automatique (textContentType, autoComplete) viennent de l'écran. */
export function TextField({ label, labelAbove = false, secure = false, inputRef, error, ground = "page", labelHidden = false, bare = false, tall = false, containerStyle, onFocus, onBlur, multiline, ...input }: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const inSheet = useInSheet();
  const onWater = useOnWater();
  // Lot « simplicité » : un seul champ de mot de passe, et l'œil pour le relire (caché par défaut).
  const [passwordShown, setPasswordShown] = useState(false);
  const invalid = !!error;
  // Recette du build 12 (la bio de « Modifier le profil » montrait deux lignes sur trois, la dernière coupée) : sur
  // l'iPhone, un champ de plusieurs lignes grandit de lui-même avec son texte ; sur le site, la zone de texte de
  // react-native-web garde sa hauteur de départ. Elle prend donc au moins la hauteur de son contenu (marges comprises),
  // lue à l'affichage et à chaque frappe, jamais moins que les 52 pt du champ (une hauteur minimale, jamais fixe).
  const growsOnWeb = multiline === true && Platform.OS === "web";
  const [webHeight, setWebHeight] = useState(0);
  // Recette à la plus grande taille du texte (point 69 : « Mot de passe » sortait du champ vide) : un champ d'une ligne
  // ne grandit que tant que son libellé y tient sur sa ligne (lib/text-fit.ts ; jamais sous 1,4, aucun effet à la taille
  // normale). La largeur du champ : celle du contenu de l'écran avant la première mise en page, puis la sienne.
  const { width: windowWidth } = useWindowDimensions();
  const [fieldWidth, setFieldWidth] = useState(0);
  // La soie du logo au bout du champ vide, comme dans les champs de recherche ; elle s'efface dès qu'on écrit.
  const silk = !multiline && !bare && !input.value;
  const textCap = multiline ? undefined : textFieldMaxScale(label, fieldWidth > 0 ? fieldWidth : contentWidth(windowWidth), secure);
  return (
    <View style={containerStyle}>
      {labelAbove ? (
        // Déjà le nom du champ pour VoiceOver : ici, seulement à l'œil.
        <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
          <Text style={styles.labelAbove} maxFontSizeMultiplier={wordSafeMaxScale(label, font.caption, (fieldWidth > 0 ? fieldWidth : contentWidth(windowWidth)) - 2 * space.page)}>
            {label}
          </Text>
        </View>
      ) : null}
      <View
        style={[styles.field, ground === "block" ? styles.fieldOnBlock : ground === "groups" ? styles.fieldOnGroups : onWater ? styles.fieldOnWater : inSheet ? styles.fieldInSheet : null, focused ? styles.fieldFocused : null, invalid ? styles.fieldInvalid : null, multiline ? styles.fieldMultiline : null, bare ? styles.fieldBare : null]}
        onLayout={multiline ? undefined : (event) => setFieldWidth(Math.floor(event.nativeEvent.layout.width))}
      >
        {silk ? <FieldSilk text={label} textStyle={styles.input} left={space.page - 1} maxFontSizeMultiplier={textCap} /> : null}
        <TextInput
          {...input}
          ref={inputRef}
          multiline={multiline}
          maxFontSizeMultiplier={textCap ?? input.maxFontSizeMultiplier}
          style={[styles.input, secure ? styles.inputWithEye : null, multiline ? styles.inputMultiline : null, bare ? styles.inputBare : null, tall ? styles.inputTall : null, growsOnWeb && webHeight > (tall ? TALL_FIELD : size.field) ? { minHeight: webHeight } : null]}
          onContentSizeChange={
            growsOnWeb
              ? (event) => {
                  setWebHeight(Math.ceil(event.nativeEvent.contentSize.height));
                  input.onContentSizeChange?.(event);
                }
              : input.onContentSizeChange
          }
          placeholder={labelAbove || labelHidden ? undefined : label}
          placeholderTextColor={color.acier}
          accessibilityLabel={label}
          // L'erreur est relue quand VoiceOver revient sur le champ (elle a déjà été annoncée en paraissant).
          accessibilityHint={error ?? input.accessibilityHint}
          // Le clavier aux couleurs du thème de l'app, pas de celui du téléphone (croquis 9 : clavier sombre).
          keyboardAppearance={getActiveScheme()}
          secureTextEntry={secure && !passwordShown}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
        />
        {/* Un champ encore vide n'a rien à relire : l'œil vient avec la première lettre, à la place de la soie. */}
        {secure && !silk ? (
          <Pressable
            onPress={() => setPasswordShown((shown) => !shown)}
            style={styles.eye}
            accessibilityRole="button"
            accessibilityLabel={passwordShown ? t.auth.hidePassword : t.auth.showPassword}
            testID="oeil-mot-de-passe"
          >
            <EyeIcon crossed={passwordShown} />
          </Pressable>
        ) : null}
      </View>
      {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  // Au-dessus du champ, aligné sur le texte tapé : 13 en acier, 6 avant la capsule.
  labelAbove: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingHorizontal: space.page, marginBottom: 6 },
  // 52 pt au repos (le croquis), plus haut si le texte grandit (« Texte plus grand » d'iOS, relecture du build 11) :
  // une hauteur fixe rognait le texte tapé et le libellé.
  field: {
    minHeight: size.field,
    borderRadius: radius.field,
    borderCurve: "continuous",
    backgroundColor: color.plinthe,
    borderWidth: 1,
    borderColor: color.plinthe,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
    // Avec le bord : le texte à 20, comme l'aide et l'erreur dessous.
    paddingLeft: space.page - 1,
  },
  fieldOnBlock: { backgroundColor: color.poseBloc, borderColor: color.poseBloc },
  // La nuit seulement (lib/in-sheet.ts) ; le jour, le gris de la page.
  fieldInSheet: getActiveScheme() === "dark" ? { backgroundColor: color.poseBloc, borderColor: color.poseBloc } : {},
  // Sur l'ivoire de la connexion (lib/on-water.ts).
  fieldOnWater: { backgroundColor: color.eauSurface, borderColor: color.eauSurface },
  fieldOnGroups: { backgroundColor: color.surface, borderColor: color.surface },
  fieldFocused: { borderWidth: 1, borderColor: color.encre },
  // Après le bord touché : un champ en erreur garde son bord d'erreur, même touché.
  fieldInvalid: { borderWidth: 1, borderColor: color.erreur },
  // Plusieurs lignes : le texte part du haut et le champ grandit avec lui.
  fieldMultiline: { alignItems: "stretch", borderRadius: radius.photo },
  // Site : le bord du champ montre déjà où l'on écrit ; pas d'anneau du navigateur en plus, dans la boîte.
  input: { flex: 1, minWidth: 0, alignSelf: "stretch", paddingRight: space.page - 1, fontSize: font.button, color: color.encre, outlineStyle: "solid", outlineWidth: 0 },
  inputWithEye: { paddingRight: 0 },
  // (52 − 22) / 2 : la première ligne tombe où tombe le texte d'un champ d'une ligne.
  inputMultiline: { minHeight: size.field, lineHeight: lineHeight.body, paddingTop: 15, paddingBottom: 15, textAlignVertical: "top" },
  inputTall: { minHeight: TALL_FIELD },
  fieldBare: { backgroundColor: "transparent", borderWidth: 0, borderRadius: 0, paddingLeft: 0 },
  inputBare: { paddingRight: 0 },
  eye: { minHeight: 44, minWidth: 44, marginRight: space.sm, alignItems: "center", justifyContent: "center" },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption, marginTop: space.xs, paddingHorizontal: space.page },
}));
