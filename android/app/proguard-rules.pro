-keepattributes *Annotation*,Exceptions,InnerClasses,Signature,Deprecated,SourceFile,LineNumberTable,EnclosingMethod

# Keep WebView JavaScript bridge methods
-keepclassmembers class com.devjorak.mudai.MainActivity$MudaiNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.devjorak.mudai.MudaiPlayBillingManager { *; }
-dontwarn android.webkit.JavascriptInterface

# Google Play Billing Library 7.x keep rules
-keep class com.android.billingclient.api.** { *; }
-keep class com.android.vending.billing.** { *; }
-dontwarn com.android.billingclient.**

# AndroidX Credential Manager & Google Identity (Native Google Sign-In)
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
-dontwarn androidx.credentials.**
-dontwarn com.google.android.libraries.identity.googleid.**

# Google AdMob (Play Store release safe)
-keep class com.devjorak.mudai.MudaiAdMobManager { *; }
-keep class com.google.android.gms.ads.** { *; }
-dontwarn com.google.android.gms.ads.**
