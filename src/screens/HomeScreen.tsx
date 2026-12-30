import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import AddShitBtnComponent from '../components/AddShitBtnComponent';
import NextShitterComponent from '../components/NextShitterComponent';
import ShitListComponent from '../components/ShitListComponent';
import StatusBarComponent from '../components/StatusBarComponent';
import {
  Booking,
  BookingNavigation,
  loadBookings,
  saveBooking,
} from '../bookings';

const myName = 'bARBS';

const HomeScreen = ({navigation}: {navigation: BookingNavigation}) => {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const activeLoad = useRef<AbortController>();

  const refresh = useCallback(async () => {
    activeLoad.current?.abort();
    const request = new AbortController();
    activeLoad.current = request;
    setLoading(true);
    setLoadError('');

    try {
      const saved = await loadBookings(request.signal);
      if (!request.signal.aborted) {
        setBookings(saved);
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setLoadError(
          error instanceof Error ? error.message : 'Please try again.',
        );
      }
    } finally {
      if (!request.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    refresh();
    return () => activeLoad.current?.abort();
  }, [refresh]);

  const addBooking = async (booking: Booking) => {
    await saveBooking(booking);
    setBookings(previous =>
      [...previous, booking].sort((a, b) => +a.dateBegin - +b.dateBegin),
    );
    refresh();
  };

  return (
    <View style={styles.container}>
      <StatusBarComponent />
      <View style={styles.nextShitterDisplay}>
        <NextShitterComponent bookings={bookings} loading={loading} />
      </View>
      <View style={styles.shitListDisplay}>
        <ShitListComponent
          bookings={bookings}
          loading={loading}
          loadError={loadError}
          onRefresh={refresh}
          navigation={navigation}
        />
      </View>
      <AddShitBtnComponent name={myName} onSave={addBooking} />
      <View style={styles.billsBtnView}>
        <Pressable
          accessibilityRole="button"
          style={styles.billsBtn}
          onPress={() =>
            navigation.navigate('BillsScreen', {
              myName,
              knownNames: [...new Set(bookings.map(entry => entry.name))],
            })
          }>
          <Text style={styles.billsBtnText}>Bills</Text>
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  nextShitterDisplay: {
    flex: 35,
  },
  shitListDisplay: {
    flex: 65,
  },
  billsBtnView: {
    position: 'absolute',
    bottom: 60,
    left: 45,
  },
  billsBtn: {
    backgroundColor: '#845ec2',
    borderRadius: 50,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  billsBtnText: {
    color: '#fef7ff',
    fontSize: 18,
    fontWeight: 'bold',
  },
});

export default HomeScreen;
