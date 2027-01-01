package com.linevault.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.util.Log;
import androidx.core.content.ContextCompat;

/**
 * Resolves the phone number and contact/caller ID name for a recorded call using:
 *  1. Android's CallLog (NUMBER + CACHED_NAME, which on Pixel includes Google Phone Caller ID)
 *  2. ContactsContract.PhoneLookup (saved Google Contacts synced to the device)
 */
final class CallerLookup {
    private static final String TAG = "LineVaultCallerLookup";

    static final class CallerInfo {
        final String phoneNumber;
        final String contactName;
        final String direction;

        CallerInfo(String phoneNumber, String contactName, String direction) {
            this.phoneNumber = phoneNumber != null ? phoneNumber.trim() : "";
            this.contactName = contactName != null ? contactName.trim() : "";
            this.direction = direction != null ? direction.trim() : "";
        }
    }

    private CallerLookup() {}

    static CallerInfo resolveForCall(
            Context context,
            long callStartedAtMs,
            String hintNumber,
            String hintDirection
    ) {
        String number = hintNumber != null ? hintNumber.trim() : "";
        String name = "";
        String direction = hintDirection != null ? hintDirection.trim() : "";

        // 1. Check CallLog for the call closest to callStartedAtMs
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG)
                == PackageManager.PERMISSION_GRANTED) {
            Cursor cursor = null;
            try {
                String[] projection = new String[]{
                        CallLog.Calls.NUMBER,
                        CallLog.Calls.CACHED_NAME,
                        CallLog.Calls.TYPE,
                        CallLog.Calls.DATE
                };
                // Allow a generous window before start time because CallLog.DATE can be when ringing began
                long minDate = Math.max(0L, callStartedAtMs - 180_000L);
                long maxDate = callStartedAtMs + 180_000L;
                cursor = context.getContentResolver().query(
                        CallLog.Calls.CONTENT_URI,
                        projection,
                        CallLog.Calls.DATE + " >= ? AND " + CallLog.Calls.DATE + " <= ?",
                        new String[]{String.valueOf(minDate), String.valueOf(maxDate)},
                        CallLog.Calls.DATE + " DESC"
                );
                if (cursor != null) {
                    long bestDiff = Long.MAX_VALUE;
                    while (cursor.moveToNext()) {
                        long rowDate = cursor.getLong(3);
                        long diff = Math.abs(rowDate - callStartedAtMs);
                        if (diff < bestDiff) {
                            bestDiff = diff;
                            String rowNum = cursor.getString(0);
                            String rowName = cursor.getString(1);
                            int rowType = cursor.getInt(2);
                            if (rowNum != null && !rowNum.trim().isEmpty()) {
                                number = rowNum.trim();
                            }
                            if (rowName != null && !rowName.trim().isEmpty()) {
                                name = rowName.trim();
                            }
                            if (rowType == CallLog.Calls.INCOMING_TYPE) {
                                direction = "incoming";
                            } else if (rowType == CallLog.Calls.OUTGOING_TYPE) {
                                direction = "outgoing";
                            }
                        }
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "CallLog query failed: " + e.getMessage());
            } finally {
                if (cursor != null) {
                    cursor.close();
                }
            }
        }

        // 2. Prefer saved Google Contact display name when READ_CONTACTS is granted
        if (!number.isEmpty()) {
            String contactDisplayName = resolveContactName(context, number);
            if (!contactDisplayName.isEmpty()) {
                name = contactDisplayName;
            }
        }

        return new CallerInfo(number, name, direction);
    }

    static String resolveContactName(Context context, String phoneNumber) {
        if (phoneNumber == null || phoneNumber.trim().isEmpty()) return "";
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
                != PackageManager.PERMISSION_GRANTED) {
            return "";
        }
        Cursor cursor = null;
        try {
            Uri uri = Uri.withAppendedPath(
                    ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                    Uri.encode(phoneNumber.trim())
            );
            cursor = context.getContentResolver().query(
                    uri,
                    new String[]{ContactsContract.PhoneLookup.DISPLAY_NAME},
                    null,
                    null,
                    null
            );
            if (cursor != null && cursor.moveToFirst()) {
                String display = cursor.getString(0);
                if (display != null && !display.trim().isEmpty()) {
                    return display.trim();
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Contacts lookup failed: " + e.getMessage());
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
        return "";
    }
}
