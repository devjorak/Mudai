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
