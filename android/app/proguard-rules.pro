-keepattributes *Annotation*
-keepclassmembers class com.devjorak.mudai.MainActivity$MudaiNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# Unity Ads SDK keep rules for R8 / ProGuard release builds
-keepattributes SourceFile,LineNumberTable
-keepattributes JavascriptInterface
-keep class com.unity3d.ads.** { *; }
-keep class com.unity3d.services.** { *; }
-keep class com.unity3d.scar.** { *; }
-dontwarn com.unity3d.services.**
-dontwarn com.unity3d.ads.**
