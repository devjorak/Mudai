-keepattributes *Annotation*
-keepclassmembers class com.devjorak.mudai.MainActivity$MudaiNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# Start.io (StartApp) SDK keep rules for R8 / ProGuard release builds
-keepattributes Exceptions,InnerClasses,Signature,Deprecated,SourceFile,LineNumberTable,*Annotation*,EnclosingMethod
-keep class com.startapp.** { *; }
-dontwarn com.startapp.**
-dontwarn android.webkit.JavascriptInterface
