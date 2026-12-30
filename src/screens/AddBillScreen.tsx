import React, {useMemo, useState} from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  SPLIT_TYPES,
  SplitType,
  computeSplit,
  formatCents,
  parseNumber,
  toCents,
} from '../bills/split';
import {storage} from '../storage';

type Params = {myName: string; knownNames?: string[]};
type Props = {navigation: any; route: any};

const UNIT: Record<SplitType, string> = {
  equal: '',
  exact: '€',
  percent: '%',
  shares: 'shares',
  adjustment: '± €',
};

const Chip = ({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    style={[styles.chip, active && styles.chipActive]}>
    <Text style={[styles.chipText, active && styles.chipTextActive]}>
      {label}
    </Text>
  </Pressable>
);

const AddBillScreen: React.FC<Props> = ({navigation, route}) => {
  const {myName, knownNames = []} = route.params as Params;

  const [description, setDescription] = useState('');
  const [amountText, setAmountText] = useState('');
  const [names, setNames] = useState<string[]>(() => [
    ...new Set([myName, ...knownNames]),
  ]);
  const [participants, setParticipants] = useState<string[]>([myName]);
  const [paidBy, setPaidBy] = useState(myName);
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [values, setValues] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  const totalCents = toCents(parseNumber(amountText));

  const result = useMemo(
    () =>
      computeSplit(
        totalCents,
        splitType,
        participants.map(p => ({
          participant: p,
          value: parseNumber(values[p] ?? ''),
        })),
      ),
    [totalCents, splitType, participants, values],
  );

  const toggleParticipant = (name: string) =>
    setParticipants(prev =>
      prev.includes(name) ? prev.filter(p => p !== name) : [...prev, name],
    );

  const addName = () => {
    const name = newName.trim();
    if (!name) {
      return;
    }
    setNames(prev => (prev.includes(name) ? prev : [...prev, name]));
    setParticipants(prev => (prev.includes(name) ? prev : [...prev, name]));
    setNewName('');
  };

  const changeSplitType = (type: SplitType) => {
    setSplitType(type);
    // Shares default to 1 each; every other mode starts empty.
    setValues(
      type === 'shares' ? Object.fromEntries(names.map(n => [n, '1'])) : {},
    );
  };

  const save = async () => {
    if (!description.trim()) {
      Alert.alert('Missing description', 'What was this bill for?');
      return;
    }
    if (!result.ok) {
      Alert.alert('Split does not add up', result.error);
      return;
    }
    setSaving(true);
    try {
      await storage.addBill({
        description: description.trim(),
        amountCents: totalCents,
        paidBy,
        splitType,
        splits: result.splits,
      });
      navigation.goBack();
    } catch (e: any) {
      Alert.alert('Could not save bill', e?.message ?? String(e));
      setSaving(false);
    }
  };

  const shareFor = (name: string) =>
    result.ok
      ? result.splits.find(s => s.participant === name)?.amountCents
      : undefined;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.titleBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backBtn}
          onPress={() => navigation.goBack()}>
          <Text style={styles.backBtnText}>←</Text>
        </Pressable>
        <Text style={styles.titleText}>Add bill</Text>
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <TextInput
            style={styles.input}
            placeholder="Description (e.g. Toilet paper)"
            placeholderTextColor="#373837"
            value={description}
            onChangeText={setDescription}
          />
          <TextInput
            style={[styles.input, styles.amountInput]}
            placeholder="0.00 €"
            placeholderTextColor="#373837"
            keyboardType="decimal-pad"
            value={amountText}
            onChangeText={setAmountText}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Split between</Text>
          <View style={styles.chipRow}>
            {names.map(n => (
              <Chip
                key={n}
                label={n}
                active={participants.includes(n)}
                onPress={() => toggleParticipant(n)}
              />
            ))}
          </View>
          <View style={styles.addNameRow}>
            <TextInput
              style={[styles.input, {flex: 1, marginBottom: 0}]}
              placeholder="Add person"
              placeholderTextColor="#373837"
              value={newName}
              onChangeText={setNewName}
              onSubmitEditing={addName}
              returnKeyType="done"
            />
            <Pressable style={styles.smallBtn} onPress={addName}>
              <Text style={styles.smallBtnText}>Add</Text>
            </Pressable>
          </View>

          <Text style={[styles.label, {marginTop: 12}]}>Paid by</Text>
          <View style={styles.chipRow}>
            {names.map(n => (
              <Chip
                key={n}
                label={n}
                active={paidBy === n}
                onPress={() => setPaidBy(n)}
              />
            ))}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>
            {SPLIT_TYPES.find(t => t.type === splitType)?.hint}
          </Text>
          <View style={styles.segment}>
            {SPLIT_TYPES.map(t => (
              <Pressable
                key={t.type}
                onPress={() => changeSplitType(t.type)}
                style={[
                  styles.segmentItem,
                  splitType === t.type && styles.segmentItemActive,
                ]}>
                <Text
                  style={[
                    styles.segmentText,
                    splitType === t.type && styles.segmentTextActive,
                  ]}>
                  {t.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {participants.map(p => {
            const share = shareFor(p);
            return (
              <View key={p} style={styles.splitRow}>
                <Text style={styles.splitName} numberOfLines={1}>
                  {p}
                </Text>
                {splitType !== 'equal' && (
                  <View style={styles.valueBox}>
                    <TextInput
                      style={styles.valueInput}
                      keyboardType={
                        splitType === 'adjustment'
                          ? 'numbers-and-punctuation'
                          : 'decimal-pad'
                      }
                      placeholder="0"
                      placeholderTextColor="#9b89b3"
                      value={values[p] ?? ''}
                      onChangeText={text =>
                        setValues(prev => ({...prev, [p]: text}))
                      }
                    />
                    <Text style={styles.unit}>{UNIT[splitType]}</Text>
                  </View>
                )}
                <Text style={styles.splitAmount}>
                  {share !== undefined ? formatCents(share) : '–'}
                </Text>
              </View>
            );
          })}

          {!result.ok && <Text style={styles.errorText}>{result.error}</Text>}
        </View>

        <Pressable
          style={[
            styles.saveBtn,
            (!result.ok || saving) && styles.saveBtnDisabled,
          ]}
          onPress={save}
          disabled={saving}>
          <Text style={styles.saveBtnText}>
            {saving ? 'Saving…' : 'Save bill'}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  backBtn: {paddingHorizontal: 12, paddingVertical: 4},
  backBtnText: {fontSize: 26, color: '#fef7ff', fontWeight: 'bold'},
  container: {flex: 1, backgroundColor: '#9b89b3'},
  titleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingVertical: 8,
    backgroundColor: '#845ec2',
  },
  titleText: {fontSize: 24, fontWeight: 'bold', color: '#fef7ff'},
  content: {padding: 15, paddingBottom: 60},
  card: {
    backgroundColor: '#fef7ff',
    borderRadius: 20,
    padding: 15,
    marginBottom: 12,
  },
  label: {fontSize: 17, fontWeight: 'bold', color: 'black', marginBottom: 8},
  input: {
    backgroundColor: '#e9daeb',
    borderRadius: 30,
    paddingHorizontal: 15,
    paddingVertical: 8,
    marginBottom: 10,
    color: 'black',
    fontSize: 16,
  },
  amountInput: {fontSize: 26, fontWeight: 'bold', textAlign: 'center'},
  chipRow: {flexDirection: 'row', flexWrap: 'wrap'},
  chip: {
    borderColor: '#845ec2',
    borderWidth: 2,
    borderRadius: 50,
    paddingVertical: 4,
    paddingHorizontal: 12,
    marginRight: 6,
    marginBottom: 6,
  },
  chipActive: {backgroundColor: '#845ec2'},
  chipText: {color: '#845ec2', fontWeight: 'bold'},
  chipTextActive: {color: '#fef7ff'},
  addNameRow: {flexDirection: 'row', alignItems: 'center', marginTop: 4},
  smallBtn: {
    backgroundColor: '#845ec2',
    borderRadius: 50,
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginLeft: 8,
  },
  smallBtnText: {color: '#fef7ff', fontWeight: 'bold'},
  segment: {
    flexDirection: 'row',
    borderColor: '#845ec2',
    borderWidth: 2,
    borderRadius: 50,
    overflow: 'hidden',
    marginBottom: 10,
  },
  segmentItem: {flex: 1, paddingVertical: 6, alignItems: 'center'},
  segmentItemActive: {backgroundColor: '#845ec2'},
  segmentText: {color: '#845ec2', fontWeight: 'bold'},
  segmentTextActive: {color: '#fef7ff'},
  splitRow: {flexDirection: 'row', alignItems: 'center', paddingVertical: 4},
  splitName: {flex: 1, fontSize: 16, color: 'black'},
  valueBox: {flexDirection: 'row', alignItems: 'center', marginRight: 10},
  valueInput: {
    backgroundColor: '#e9daeb',
    borderRadius: 15,
    width: 70,
    paddingHorizontal: 8,
    paddingVertical: 4,
    textAlign: 'right',
    color: 'black',
  },
  unit: {marginLeft: 4, color: '#373837', width: 42},
  splitAmount: {
    width: 80,
    textAlign: 'right',
    fontWeight: 'bold',
    color: '#845ec2',
  },
  errorText: {color: '#b00020', marginTop: 8, fontWeight: 'bold'},
  saveBtn: {
    backgroundColor: '#845ec2',
    borderRadius: 50,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveBtnDisabled: {opacity: 0.5},
  saveBtnText: {color: '#fef7ff', fontSize: 18, fontWeight: 'bold'},
});

export default AddBillScreen;
