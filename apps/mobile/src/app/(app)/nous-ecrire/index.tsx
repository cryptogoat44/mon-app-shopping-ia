import { ScrollView, Text } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SUPPORT_TOPICS, type SupportThread } from "@monapp/shared-types";
import { ActionLines } from "@/components/action-line";
import { ContactEntry } from "@/components/contact-entry";
import { LoadFailure } from "@/components/load-failure";
import { AppRefreshControl, FirstLoadPlaceholder } from "@/components/refresh-control";
import { SafeAreaView } from "@/components/safe-area";
import { PushedHeader, ScreenTitle, useScrolledUnder } from "@/components/screen-header";
import { SectionTitle } from "@/components/section-title";
import { SupportLine } from "@/components/support-line";
import { getActiveLocale, t } from "@/i18n";
import { CONTACT_EMAIL } from "@/lib/contact";
import { loadErrorMessage } from "@/lib/load-error";
import { conversationTime, conversationTimeSpoken } from "@/lib/message-thread";
import { supportReachable } from "@/lib/support";
import { useDayStart } from "@/lib/use-clock";
import { useSupport } from "@/lib/use-support";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Nous écrire » (croquis validé par le fondateur le 31 décembre 2026) : de quoi s'agit-il ? Et, dès qu'on a écrit une
// fois, les conversations d'abord. On y vient de Réglages, de l'Aide et de la notification d'une réponse. Formulaire
// fermé : les conversations restent, et l'e-mail remplace les sujets.
export default function WriteToUsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { scrolled, scrollProps } = useScrolledUnder();
  const { overview, known, failure, refresh } = useSupport();
  const { support } = t;
  const started = overview.threads.length > 0;

  const topics = (detailed: boolean) => (
    <ActionLines style={detailed ? styles.topics : null}>
      {SUPPORT_TOPICS.map((topic) => (
        <SupportLine
          key={topic}
          label={support.topics[topic].label}
          detail={detailed ? support.topics[topic].detail : undefined}
          onPress={() => router.push({ pathname: "/nous-ecrire/nouveau", params: { sujet: topic } })}
          testID={`sujet-${topic}`}
        />
      ))}
    </ActionLines>
  );
  const closed = (
    <>
      <Text style={styles.body}>{CONTACT_EMAIL ? support.closed : support.closedNoEmail}</Text>
      {CONTACT_EMAIL ? <ContactEntry asLine email={CONTACT_EMAIL} textStyle={styles.body} style={styles.contact} /> : null}
    </>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} title={support.title} scrolled={scrolled} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}
        refreshControl={<AppRefreshControl onRefresh={refresh} />}
        {...scrollProps}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {!known ? (
          failure ? (
            <LoadFailure message={loadErrorMessage(failure, support.loadError)} onRetry={() => void refresh()} />
          ) : (
            <FirstLoadPlaceholder />
          )
        ) : !supportReachable(overview) ? (
          closed
        ) : started ? (
          <>
            <SectionTitle first title={support.threads} style={styles.tight} />
            <ActionLines>
              {overview.threads.map((thread) => (
                <ThreadLine key={thread.id} thread={thread} onPress={() => router.push({ pathname: "/nous-ecrire/[id]", params: { id: thread.id } })} />
              ))}
            </ActionLines>
            <SectionTitle title={support.newMessage} style={styles.tight} />
            {overview.open ? topics(false) : closed}
          </>
        ) : (
          <>
            <ScreenTitle>{support.question}</ScreenTitle>
            <Text style={styles.lead}>{support.answerHere}</Text>
            {topics(true)}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ThreadLine({ thread, onPress }: { thread: SupportThread; onPress: () => void }) {
  const { support } = t;
  const today = new Date(useDayStart());
  const locale = getActiveLocale();
  const { label } = support.topics[thread.topic];
  const excerpt = thread.lastFromTeam ? thread.excerpt : support.excerptMine(thread.excerpt);
  return (
    <SupportLine
      label={label}
      excerpt={excerpt}
      when={conversationTime(thread.lastAt, locale, today)}
      unread={thread.unread}
      spoken={[label, thread.unread ? support.newReply : null, excerpt, conversationTimeSpoken(thread.lastAt, locale, today)].filter(Boolean).join(". ")}
      onPress={onPress}
      testID={`conversation-equipe-${thread.id}`}
    />
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, paddingTop: space.cell, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  lead: { marginTop: space.xs, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  topics: { marginTop: space.cell },
  tight: { marginBottom: space.xs },
  contact: { marginTop: space.xs },
}));
