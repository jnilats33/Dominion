package app.dominion.mobile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.appcheck.FirebaseAppCheck;

@CapacitorPlugin(name = "DominionAppCheck")
public class DominionAppCheckPlugin extends Plugin {
    @PluginMethod
    public void getToken(PluginCall call) {
        try {
            FirebaseAppCheck.getInstance().getAppCheckToken(false)
                .addOnSuccessListener(result -> {
                    JSObject response = new JSObject();
                    response.put("token", result.getToken());
                    response.put("expireTimeMillis", result.getExpireTimeMillis());
                    call.resolve(response);
                })
                .addOnFailureListener(error -> call.reject("Native App Check failed", "NATIVE_APPCHECK_FAILED"));
        } catch (Exception error) {
            call.reject("Native App Check unavailable", "NATIVE_APPCHECK_UNAVAILABLE");
        }
    }
}
