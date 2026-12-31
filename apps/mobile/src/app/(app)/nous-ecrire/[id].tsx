import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SUPPORT_TEXT_MAX_LENGTH, type SupportConversation, type SupportMessage } from "@monapp/shared-types";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { MESSAGE_MAX_SHARE } from "@/components/message-photo";
import { AppRefreshControl, FirstLoadPlaceholder } from "@/components/refresh-control";
import { SafeAreaView } from "@/components/safe-area";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { WriteBar } from "@/components/write-bar";
import { getActiveLocale, t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { errorKind, errorMessage, loadErrorMessage } from "@/lib/load-error";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { keepSupportDraft, landedReply, messageStamp, supportDraft, type UncertainMessage } from "@/lib/support";
import { onSupportNews, openSupportConversation, sendSupportReply } from "@/lib/support-store";
import { useDayStart } from "@/lib/use-clock";
import { useForegroundReturn } from "@/lib/use-foreground-return";
import { useSupport } from "@/lib/use-support";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Nous écrire », la conversation (croquis validé par le fondateur le 31 décembre 2026) : les bulles de Messages, sous
// chacune son heure, et la barre pour répondre. L'ouvrir marque les réponses comme lues.
export default function SupportTalkScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Talk key={id} id={id} />;
}

function Talk({ id }: { id: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { scrolled, scrollProps } = useScrolledUnder();
  const { support } = t;
  const userId = useAuth().session?.user.id ?? null;
  const { overview, known } = useSupport();
  const [talk, setTalk] = useState<SupportConversation | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [text, setText] = useState(() => supportDraft(userId, id));
  const [sending, setSending] = useState(false);
  const [sendFailure, setSendFailure] = useState<string | null>(null);
  const uncertain = useRef<UncertainMessage | null>(null);
  const list = useRef<ScrollView>(null);
  // Une lecture partie avant un envoi ne remplace pas ce qui l'a suivi.
  const reading = useRef(0);

  const load = useCallback(async (): Promise<RefreshOutcome> => {
    reading.current += 1;
    const mine = reading.current;
    try {
      const read = await openSupportConversation(id);
      if (reading.current !== mine) return "done";
      setTalk(read);
      setFailure(null);
      return "done";
    } catch (error) {
      if (reading.current === mine) setFailure(error);
      return "failed";
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );
  useForegroundReturn(() => void load());
  useEffect(() => onSupportNews(() => void load()), [load]);

  function showLast() {
    list.current?.scrollToEnd({ animated: false });
  }

  function change(next: string) {
    setText(next);
    keepSupportDraft(userId, id, next);
  }

  /** Vrai si ce texte, dont l'envoi est resté sans réponse, est déjà dans la conversation. */
  async function alreadyThere(body: string): Promise<boolean> {
    const doubt = uncertain.current;
    if (doubt?.text !== body) return false;
    return landedReply(await openSupportConversation(id), doubt);
  }

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    const startedAt = uncertain.current?.text === body ? uncertain.current.startedAt : Date.now();
    setSendFailure(null);
    setSending(true);
    try {
      if (!(await alreadyThere(body))) await sendSupportReply(id, body);
      uncertain.current = null;
      change("");
      await load();
    } catch (error) {
      const kind = errorKind(error);
      uncertain.current = kind === "offline" || kind === "slow" || kind === "server" ? { text: body, startedAt } : null;
      setSendFailure(errorMessage(error, support.sendError));
    }
    setSending(false);
  }

  // Sous la barre : la place gardée en bas de l'écran, ou 8 pt au-dessus du clavier (comme dans Messages).
  const below = Math.max(insets.bottom, space.sm);
  const topic = talk?.topic ?? overview.threads.find((thread) => thread.id === id)?.topic;
  const answered = talk?.messages.some((message) => message.fromTeam) === true;
  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/nous-ecrire"))} title={topic ? support.topics[topic].label : support.title} scrolled={scrolled} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={space.sm - below}>
        <ScrollView
          ref={list}
          style={styles.flex}
          contentContainerStyle={styles.thread}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          // Le dernier message reste en vue : à l'ouverture, à l'arrivée d'un autre, clavier ouvert ou barre qui grandit.
          onContentSizeChange={showLast}
          onLayout={showLast}
          refreshControl={<AppRefreshControl onRefresh={load} />}
          {...scrollProps}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          {talk ? (
            <>
              {talk.messages.map((message) => (
                <Bubble key={message.id} message={message} />
              ))}
              <Text style={styles.note}>{answered ? support.neverPassword : support.answerHere}</Text>
            </>
          ) : failure ? (
            <LoadFailure message={loadErrorMessage(failure, support.loadError)} onRetry={() => void load()} />
          ) : (
            <FirstLoadPlaceholder />
          )}
        </ScrollView>
        {talk && known ? (
          <View style={[styles.footer, { paddingBottom: below }]}>
            {sendFailure ? <ErrorMessage style={styles.failure}>{sendFailure}</ErrorMessage> : null}
            {overview.open ? (
              <WriteBar
                label={support.reply}
                value={text}
                onChangeText={change}
                onSend={() => void send()}
                sendLabel={support.sendReply}
                ready={text.trim() !== "" && !sending}
                sending={sending}
                editable={!sending}
                multiline
                maxLength={SUPPORT_TEXT_MAX_LENGTH}
                autoCapitalize="sentences"
                textContentType="none"
                autoComplete="off"
                testID="envoyer-reponse-equipe"
              />
            ) : (
              <Text style={styles.closed}>{support.closedNoEmail}</Text>
            )}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Bubble({ message }: { message: SupportMessage }) {
  const stamp = messageStamp(message, getActiveLocale(), new Date(useDayStart()));
  const { fromTeam, body } = message;
  return (
    <View style={[styles.message, fromTeam ? null : styles.messageMine]} accessible accessibilityLabel={`${fromTeam ? body : t.support.excerptMine(body)}. ${stamp}`}>
      <View style={[styles.bubble, fromTeam ? styles.bubbleTeam : styles.bubbleMine]}>
        <Text selectable style={[styles.text, fromTeam ? null : styles.textMine]}>
          {body}
        </Text>
      </View>
      <Text style={styles.stamp}>{stamp}</Text>
    </View>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  flex: { flex: 1 },
  thread: { flexGrow: 1, paddingHorizontal: space.page, paddingTop: space.cell, paddingBottom: space.md, gap: space.md, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  message: { maxWidth: `${MESSAGE_MAX_SHARE * 100}%`, alignSelf: "flex-start", alignItems: "flex-start" },
  messageMine: { alignSelf: "flex-end", alignItems: "flex-end" },
  bubble: { borderRadius: radius.bubble, borderCurve: "continuous", paddingHorizontal: 14, paddingVertical: 9 },
  bubbleTeam: { backgroundColor: color.plinthe },
  // La vôtre, comme dans Messages : noire le jour, ivoire la nuit.
  bubbleMine: { backgroundColor: color.vert },
  text: { fontSize: font.body, lineHeight: lineHeight.body, color: color.encre },
  textMine: { color: color.blanc },
  stamp: { marginTop: space.xs, marginHorizontal: space.xs, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  note: { marginHorizontal: space.xs, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  footer: { paddingHorizontal: space.page, paddingTop: space.sm, gap: space.sm, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  failure: { paddingHorizontal: space.xs, fontSize: font.secondary, lineHeight: lineHeight.secondary },
  closed: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center" },
}));
