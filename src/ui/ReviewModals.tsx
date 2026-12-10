import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { track } from '../analytics/track';
import { FEEDBACK_CONFIG, REVIEW_COPY as C } from '../review/config';
import { FeedbackError, sendFeedback } from '../review/feedback';
import { theme } from './theme';

/** iOS only: "Enjoying the game?" before Apple's review sheet. Closing it any other way counts as asked. */
export function ReviewAsk({
  games,
  onAnswer,
}: {
  /** Milestones reached, or null when closed. */
  games: number | null;
  onAnswer: (enjoying: boolean | null) => void;
}) {
  if (games === null) return null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => onAnswer(null)}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.icon}>⚓</Text>
          <Text style={styles.title}>{C.askTitle}</Text>
          <Text style={styles.lineCentre}>{C.askLine.replace('{games}', String(games))}</Text>
          <Pressable
            onPress={() => onAnswer(true)}
            style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>{C.askYes}</Text>
          </Pressable>
          <Pressable
            onPress={() => onAnswer(false)}
            style={({ pressed }) => [styles.secondary, pressed && styles.secondaryPressed]}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryText}>{C.askNo}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Settings → Send feedback, and "Not really". One required message, never an
 * email. A failed send keeps the text.
 */
export function FeedbackModal({
  from,
  levelReached,
  onClose,
}: {
  /** Where it was opened from, or null when closed. */
  from: 'settings' | 'review' | null;
  /** Ports owned, sent with the message. */
  levelReached: number;
  onClose: () => void;
}) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!from) return;
    setError('');
    setSent(false);
    track('feedback_open', { from });
  }, [from]);

  if (!from) return null;
  const max = FEEDBACK_CONFIG.maxLength;

  const close = () => {
    if (sending) return;
    if (!sent) track('feedback_cancelled');
    onClose();
  };

  const submit = async () => {
    if (sending) return;
    const text = message.trim();
    if (!text) {
      setError(C.needMessage);
      return;
    }
    setError('');
    setSending(true);
    try {
      await sendFeedback(text, levelReached);
      track('feedback_sent', { length: Math.min(text.length, max) });
      setMessage('');
      setSent(true);
    } catch (e) {
      console.warn('Feedback: not sent:', e instanceof Error ? e.message : e);
      track('feedback_failed', { reason: (e instanceof FeedbackError ? e.code : 'network').slice(0, 40) });
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      setError(offline ? C.offline : C.sendFailed);
    } finally {
      setSending(false);
    }
  };

  const review = from === 'review';
  return (
    <Modal transparent animationType="fade" visible onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {sent ? (
            <>
              <Text style={styles.title}>{C.thanksTitle}</Text>
              <Text style={styles.lineCentre}>{C.thanksLine}</Text>
              <Pressable onPress={close} style={({ pressed }) => [styles.primary, pressed && styles.pressed]} accessibilityRole="button">
                <Text style={styles.primaryText}>{C.close}</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.title}>{review ? C.notReallyTitle : C.feedbackTitle}</Text>
              <Text style={styles.line}>{review ? C.notReallyLine : C.feedbackLine}</Text>
              <TextInput
                style={styles.input}
                value={message}
                onChangeText={(t) => {
                  setMessage(t);
                  if (t.trim()) setError('');
                }}
                placeholder={C.messagePlaceholder}
                placeholderTextColor={theme.textDim}
                maxLength={max}
                multiline
                autoFocus
                editable={!sending}
                textAlignVertical="top"
                accessibilityLabel="Your feedback"
              />
              <Text style={[styles.count, message.length > max * 0.9 && styles.countNear]}>
                {message.length} / {max}
              </Text>
              {!!error && <Text style={styles.error}>{error}</Text>}
              <Pressable
                disabled={sending}
                onPress={() => void submit()}
                style={({ pressed }) => [styles.primary, pressed && styles.pressed, sending && styles.busy]}
                accessibilityRole="button"
              >
                {sending ? (
                  <View style={styles.sendingRow}>
                    <ActivityIndicator color={theme.onAccent} size="small" />
                    <Text style={styles.primaryText}>{C.sending}</Text>
                  </View>
                ) : (
                  <Text style={styles.primaryText}>{C.submit}</Text>
                )}
              </Pressable>
              <Pressable
                disabled={sending}
                onPress={close}
                style={({ pressed }) => [styles.secondary, pressed && styles.secondaryPressed, sending && styles.busy]}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryText}>{C.cancel}</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(11,61,107,0.55)', alignItems: 'center', justifyContent: 'center', padding: 22 },
  card: {
    backgroundColor: theme.panel,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 20,
    width: '100%',
    maxWidth: 380,
    gap: 10,
  },
  icon: { fontSize: 34, textAlign: 'center' },
  title: { color: theme.text, fontSize: 20, fontWeight: '900', textAlign: 'center' },
  line: { color: theme.text, fontSize: 14, lineHeight: 20 },
  lineCentre: { color: theme.text, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  input: {
    minHeight: 120,
    maxHeight: 220,
    backgroundColor: theme.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 12,
    color: theme.text,
    fontSize: 14,
  },
  count: { color: theme.textDim, fontSize: 12, textAlign: 'right' },
  countNear: { color: '#b3541e', fontWeight: '700' },
  error: { color: '#b3541e', fontSize: 12, lineHeight: 17, fontWeight: '700' },
  primary: { marginTop: 4, backgroundColor: theme.accent, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  primaryText: { color: theme.onAccent, fontSize: 15, fontWeight: '900' },
  pressed: { opacity: 0.85 },
  busy: { opacity: 0.6 },
  sendingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  secondary: {
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.panelAlt,
  },
  secondaryPressed: { backgroundColor: theme.border },
  secondaryText: { color: theme.text, fontSize: 15, fontWeight: '800' },
});
