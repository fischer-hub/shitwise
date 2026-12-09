import React from 'react';
import {
  Button,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {format} from 'date-fns';
import {Booking, BookingNavigation} from '../bookings';

const styles = StyleSheet.create({
  shitListContainer: {
    backgroundColor: '#9b89b3',
    flex: 1,
    paddingTop: 20,
  },
  status: {
    marginHorizontal: 15,
    marginBottom: 8,
  },
  itemTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: 'black',
  },
  itemDate: {
    fontSize: 18,
    fontWeight: 'bold',
    color: 'black',
  },
  itemMoreBtn: {
    flex: 1,
    marginLeft: 5,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  itemMoreIcon: {
    fontSize: 39,
    color: '#845ec2',
  },
  shitListEntryContainer: {
    backgroundColor: '#fef7ff',
    borderRadius: 10,
    marginHorizontal: 15,
    marginVertical: 7,
    padding: 13,
    flexDirection: 'row',
  },
});

const renderShitListEntry = (entry: Booking, navigation: BookingNavigation) => {
  return (
    <TouchableOpacity
      onPress={() => navigation.navigate('ShitListEntryScreen', {entry})}>
      <View style={styles.shitListEntryContainer}>
        <View>
          <Text style={styles.itemTitle}>{entry.name}</Text>
          <Text style={styles.itemDate}>
            Shittapointment: {format(entry.dateBegin, 'dd.MM.yyyy')}
          </Text>
        </View>
        <View style={styles.itemMoreBtn}>
          <Text style={styles.itemMoreIcon}>›</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
};

type Props = {
  bookings: Booking[];
  loading: boolean;
  loadError: string;
  navigation: BookingNavigation;
  onRefresh: () => void;
};

const ShitListComponent = ({
  bookings,
  loading,
  loadError,
  navigation,
  onRefresh,
}: Props) => {
  return (
    <View style={styles.shitListContainer}>
      {loadError ? (
        <Text accessibilityRole="alert" style={styles.status}>
          Could not load bookings. {loadError}
        </Text>
      ) : null}
      {Platform.OS === 'web' || loadError ? (
        <View style={styles.status}>
          <Button
            title="Refresh bookings"
            onPress={onRefresh}
            disabled={loading}
          />
        </View>
      ) : null}
      <FlatList
        refreshControl={
          Platform.OS === 'web' ? undefined : (
            <RefreshControl refreshing={loading} onRefresh={onRefresh} />
          )
        }
        data={bookings}
        renderItem={({item}) => renderShitListEntry(item, navigation)}
        keyExtractor={(item, index) =>
          `${item.dateBegin.toISOString()}-${item.name}-${index}`
        }
        ListEmptyComponent={
          loadError ? null : (
            <Text style={styles.status}>
              {loading ? 'Loading bookings…' : 'No bookings yet.'}
            </Text>
          )
        }
      />
    </View>
  );
};

export default ShitListComponent;
