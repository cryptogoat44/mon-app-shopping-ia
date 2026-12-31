import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SUPPORT_TEXT_MAX_LENGTH, SUPPORT_TEXT_MIN_LENGTH, type SupportTopic } from "@monapp/shared-types";
import { Button } from "@/components/button";
import { ContactEntry } from "@/components/contact-entry";
import { ErrorMessage } from "@/components/error-message";
import { SafeAreaView } from "@/components/safe-area";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { TextField } from "@/components/text-field";
import { getActiveLocale, t } from "@/i18n";
import { ApiError } from "@/lib/api-error";
import { useAuth } from "@/lib/auth-context";
import { CONTACT_EMAIL } from "@/lib/contact";
import { contactContext } from "@/lib/contact-context";
import { errorKind, errorMessage } from "@/lib/load-error";
import { detailLines, detailsToSend, keepSupportDraft, landedThread, supportDraft, supportTopic, type UncertainMessage } from "@/lib/support";
import { readSupport, sendSupportMessage } from "@/lib/support-store";
import { useToast } from "@/lib/toast-context";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Nous écrire », le message (croquis validé par le fondateur le 31 décembre 2026) : un champ, ce qui part avec lui,
// montré et retirable, puis « Envoyer ». Ce qui est écrit reste après un échec, et si l'on quitte l'écran.
export default function NewSupportMessageScreen() {
  const topic = supportTopic(useLocalSearchParams<{ sujet?: string }>().sujet);
  if (!topic) return <Redirect href="/nous-ecrire" />;
  return <NewMessage key={topic} topic={topic} />;
}

/** Au-delà, le compte des caractères se montre. */
const COUNTER_FROM = SUPPORT_TEXT_MAX_LENGTH - 200;

function NewMessage({ topic }: { topic: SupportTopic }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { scrolled, scrollProps } = useScrolledUnder();
  const { showToast } = useToast();
  const userId = useAuth().session?.user.id ?? null;
  const { support } = t;
  const [text, setText] = useState(() => supportDraft(userId, topic));
  // Figé à l'ouverture : ce que le membre lit est ce qui part.
  const [context] = useState(contactContext);
  const [attached, setAttached] = useState(true);
  const [tooShort, setTooShort] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<{ text: string; closed: boolean } | null>(null);
  // Un envoi resté sans réponse a pu arriver : avant de renvoyer le même texte, la liste est relue.
  const uncertain = useRef<UncertainMessage | null>(null);
  const lines = detailLines(context, getActiveLocale());

  function change(next: string) {
    setText(next);
    setTooShort(false);
    keepSupportDraft(userId, topic, next);
  }

  async function deliver(body: string): Promise<string> {
    const doubt = uncertain.current;
    if (userId && doubt?.text === body) {
      const landed = landedThread(await readSupport(userId), topic, doubt);
      if (landed) return landed;
    }
    return sendSupportMessage(topic, body, detailsToSend(context, attached));
  }

  async function send() {
    const body = text.trim();
    if (body.length < SUPPORT_TEXT_MIN_LENGTH) return setTooShort(true);
    const startedAt = uncertain.current?.text === body ? uncertain.current.startedAt : Date.now();
    setFailure(null);
    setSending(true);
    try {
      const id = await deliver(body);
      keepSupportDraft(userId, topic, "");
      showToast(support.sent);
      router.replace({ pathname: "/nous-ecrire/[id]", params: { id } });
    } catch (error) {
      const kind = errorKind(error);
      const closed = error instanceof ApiError && error.body.error === "support_unavailable";
      uncertain.current = !closed && (kind === "offline" || kind === "slow" || kind === "server") ? { text: body, startedAt } : null;
      setFailure({ text: errorMessage(error, support.sendError), closed });
      setSending(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/nous-ecrire"))} title={support.topics[topic].label} scrolled={scrolled} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        {...scrollProps}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        <TextField
          label={support.messageLabel}
          labelAbove
          tall
          multiline
          value={text}
          onChangeText={change}
          maxLength={SUPPORT_TEXT_MAX_LENGTH}
          autoCapitalize="sentences"
          textContentType="none"
          autoComplete="off"
          editable={!sending}
          error={tooShort ? support.tooShort : null}
          testID="message-equipe"
        />
        {text.length >= COUNTER_FROM ? (
          <Text style={styles.counter} accessibilityLiveRegion="polite">
            {text.length} / {SUPPORT_TEXT_MAX_LENGTH}
          </Text>
        ) : null}

        {lines.length > 0 ? (
          <View style={styles.joined}>
            <View style={styles.joinedTop}>
              <Text style={styles.joinedTitle}>{attached ? support.attached : support.notAttached}</Text>
              <Pressable
                onPress={() => setAttached((on) => !on)}
                disabled={sending}
                style={withPressed(styles.joinedAction)}
                accessibilityRole="button"
                accessibilityLabel={attached ? support.detachLabel : support.attachLabel}
                testID="details-joints"
              >
                <Text style={styles.joinedTitle}>{attached ? support.detach : support.attach}</Text>
              </Pressable>
            </View>
            {attached
              ? lines.map((line) => (
                  <View key={line.label} style={styles.pair} accessible accessibilityLabel={`${line.label}, ${line.value}`}>
                    <Text style={styles.name}>{line.label}</Text>
                    <Text style={styles.value}>{line.value}</Text>
                  </View>
                ))
              : null}
          </View>
        ) : null}
        <Text style={styles.note}>{attached && lines.length > 0 ? support.withDetails : support.withoutDetails}</Text>

        <Button label={support.send} onPress={send} loading={sending} disabled={text.trim() === ""} fullWidth style={styles.send} testID="envoyer-message-equipe" />
        {failure ? <ErrorMessage style={styles.failure}>{failure.text}</ErrorMessage> : null}
        {failure?.closed && CONTACT_EMAIL ? <ContactEntry asLine email={CONTACT_EMAIL} textStyle={styles.failure} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, paddingTop: space.cell, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  counter: { marginTop: space.xs, paddingHorizontal: space.page, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "right" },
  joined: { marginTop: space.page, paddingHorizontal: space.page, paddingBottom: space.cell, borderRadius: radius.photo, borderCurve: "continuous", backgroundColor: color.plinthe },
  joinedTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  joinedAction: { minHeight: size.touchTarget, minWidth: size.touchTarget, alignItems: "flex-end", justifyContent: "center" },
  joinedTitle: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  pair: { flexDirection: "row", flexWrap: "wrap", columnGap: space.cell, marginBottom: space.xs },
  name: { minWidth: 72, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  value: { flex: 1, minWidth: 160, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  note: { marginTop: space.sm, paddingHorizontal: space.page, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  send: { marginTop: space.lg },
  failure: { marginTop: space.sm, paddingHorizontal: space.page, fontSize: font.secondary, lineHeight: lineHeight.secondary },
}));
