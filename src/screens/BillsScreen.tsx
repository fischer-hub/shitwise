import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {format} from 'date-fns';
import {
  Bill,
  Settlement,
  SPLIT_TYPES,
  Transfer,
  computeBalances,
  formatCents,
  simplifyDebts,
} from '../bills/split';
import {storage} from '../storage';

type Params = {myName: string; knownNames?: string[]};
type Props = {navigation: any; route: any};

const BillsScreen: React.FC<Props> = ({navigation, route}) => {
  const {myName, knownNames = []} = route.params as Params;
  const [bills, setBills] = useState<Bill[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [b, s] = await Promise.all([
        storage.getBills(),
        storage.getSettlements(),
      ]);
      setBills(b);
      setSettlements(s);
      setLoadError(null);
    } catch (e: any) {
      setLoadError(e?.message ?? String(e));
    } finally {
      setRefreshing(false);
    }
  }, []);

  // The screen remounts each time it is shown, so loading on mount also covers
  // coming back from AddBillScreen.
  useEffect(() => {
    load();
  }, [load]);

  const balances = useMemo(
    () => computeBalances(bills, settlements),
    [bills, settlements],
  );
  const transfers = useMemo(() => simplifyDebts(balances), [balances]);
  const myBalance = balances.get(myName) ?? 0;

  const allNames = useMemo(() => {
    const names = new Set<string>([myName, ...knownNames]);
    bills.forEach(b => {
      names.add(b.paidBy);
      b.splits.forEach(s => names.add(s.participant));
    });
    return [...names];
  }, [bills, knownNames, myName]);

  const recordSettlement = (t: Transfer) => {
    Alert.alert(
      'Settle up',
      `Record that ${t.from} paid ${t.to} ${formatCents(t.amountCents)}?`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Record',
          onPress: async () => {
            try {
              await storage.addSettlement(t);
              load();
            } catch (e: any) {
              Alert.alert('Could not save', e?.message ?? String(e));
            }
          },
        },
      ],
    );
  };

  const deleteBill = (bill: Bill) => {
    Alert.alert('Delete bill', `Delete "${bill.description}"?`, [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await storage.deleteBill(bill.id);
            load();
          } catch (e: any) {
            Alert.alert('Could not delete', e?.message ?? String(e));
          }
        },
      },
    ]);
  };

  const renderBill = ({item}: {item: Bill}) => {
    const mine = item.splits.find(s => s.participant === myName);
    const typeHint =
      SPLIT_TYPES.find(t => t.type === item.splitType)?.hint ?? '';
    return (
      <Pressable onLongPress={() => deleteBill(item)} style={styles.billCard}>
        <View style={{flex: 1}}>
          <Text style={styles.billTitle} numberOfLines={1}>
            {item.description}
          </Text>
          <Text style={styles.billSub}>
            {item.paidBy} paid {formatCents(item.amountCents)} ·{' '}
            {format(item.createdAt, 'dd.MM.yyyy')}
          </Text>
          <Text style={styles.billSub}>
            {typeHint} between {item.splits.map(s => s.participant).join(', ')}
          </Text>
        </View>
        <View style={styles.billRight}>
          {mine ? (
            <>
              <Text style={styles.billSub}>your share</Text>
              <Text style={styles.billShare}>
                {formatCents(mine.amountCents)}
              </Text>
            </>
          ) : (
            <Text style={styles.billSub}>not involved</Text>
          )}
        </View>
      </Pressable>
    );
  };

  const header = (
    <View>
      <View style={styles.balanceCard}>
        <Text style={styles.balanceLabel}>
          {myBalance > 0
            ? 'You are owed'
            : myBalance < 0
            ? 'You owe'
            : 'All settled up'}
        </Text>
        {myBalance !== 0 && (
          <Text style={styles.balanceValue}>
            {formatCents(Math.abs(myBalance))}
          </Text>
        )}
        <Text style={styles.backendLabel}>storage: {storage.name}</Text>
      </View>

      {loadError && (
        <Text style={styles.errorText}>Could not load bills: {loadError}</Text>
      )}

      {transfers.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Settle up</Text>
          {transfers.map(t => (
            <View key={`${t.from}->${t.to}`} style={styles.transferRow}>
              <Text style={styles.transferText}>
                <Text style={styles.bold}>{t.from}</Text> pays{' '}
                <Text style={styles.bold}>{t.to}</Text>{' '}
                {formatCents(t.amountCents)}
              </Text>
              <Pressable
                style={styles.smallBtn}
                onPress={() => recordSettlement(t)}>
                <Text style={styles.smallBtnText}>Record</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}

      <Text style={[styles.sectionTitle, styles.billsTitle]}>Bills</Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.titleBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backBtn}
          onPress={() => navigation.goBack()}>
          <Text style={styles.backBtnText}>←</Text>
        </Pressable>
        <Text style={styles.titleText}>Split bills</Text>
      </View>
      <FlatList
        data={bills}
        keyExtractor={b => b.id}
        renderItem={renderBill}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <Text style={styles.emptyText}>No bills yet. Tap + to add one.</Text>
        }
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={load} />
        }
        contentContainerStyle={{paddingBottom: 140}}
      />
      <View style={styles.fab}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add bill"
          style={styles.fabBtn}
          onPress={() =>
            navigation.navigate('AddBillScreen', {myName, knownNames: allNames})
          }>
          <Text style={styles.fabText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  fabBtn: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#845ec2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabText: {color: '#fef7ff', fontSize: 40, fontWeight: 'bold', lineHeight: 44},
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
  balanceCard: {
    backgroundColor: '#fef7ff',
    margin: 15,
    borderRadius: 25,
    padding: 20,
    alignItems: 'center',
  },
  balanceLabel: {fontSize: 20, color: 'black', fontWeight: 'bold'},
  balanceValue: {fontSize: 34, color: '#845ec2', fontWeight: 'bold'},
  backendLabel: {fontSize: 12, color: '#9b89b3', marginTop: 6},
  section: {
    backgroundColor: '#fef7ff',
    marginHorizontal: 15,
    borderRadius: 15,
    padding: 13,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: 'black',
    marginBottom: 6,
  },
  billsTitle: {marginHorizontal: 18, marginTop: 14, color: '#fef7ff'},
  transferRow: {flexDirection: 'row', alignItems: 'center', paddingVertical: 5},
  transferText: {flex: 1, fontSize: 16, color: 'black'},
  bold: {fontWeight: 'bold'},
  smallBtn: {
    backgroundColor: '#845ec2',
    borderRadius: 50,
    paddingVertical: 4,
    paddingHorizontal: 12,
  },
  smallBtnText: {color: '#fef7ff', fontWeight: 'bold'},
  billCard: {
    backgroundColor: '#fef7ff',
    borderRadius: 10,
    marginHorizontal: 15,
    marginVertical: 6,
    padding: 13,
    flexDirection: 'row',
  },
  billTitle: {fontSize: 20, fontWeight: 'bold', color: 'black'},
  billSub: {fontSize: 13, color: '#373837'},
  billRight: {alignItems: 'flex-end', justifyContent: 'center', marginLeft: 8},
  billShare: {fontSize: 18, fontWeight: 'bold', color: '#845ec2'},
  emptyText: {
    textAlign: 'center',
    color: '#fef7ff',
    fontSize: 16,
    marginTop: 20,
  },
  errorText: {
    color: '#b00020',
    backgroundColor: '#fef7ff',
    margin: 15,
    padding: 10,
    borderRadius: 10,
  },
  fab: {position: 'absolute', bottom: 40, right: 40},
});

export default BillsScreen;
