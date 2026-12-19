package app.nidito;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import java.text.DateFormat;
import java.util.Date;
import org.json.JSONObject;

/** Home-screen widget: the child's name and the clock time of the last sleep, feed and diaper. Tapping it opens the app. */
public class NiditoWidget extends AppWidgetProvider {
    static final String PREFS = "nidito_widget";

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) { draw(ctx, mgr, ids); }

    static String clock(Context ctx, long ms) {
        return ms > 0 ? DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(ms)) : "–";
    }

    static void draw(Context ctx, AppWidgetManager mgr, int[] ids) {
        String raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("data", "{}");
        String name = "Nidito", sleep = "–", food = "–", diaper = "–";
        try {
            JSONObject o = new JSONObject(raw);
            name = o.optString("name", "Nidito");
            if (name.isEmpty()) name = "Nidito";
            long sleepAt = o.optLong("sleepAt", 0);
            sleep = (o.optBoolean("sleeping", false) ? "☾ " : "☀ ") + clock(ctx, sleepAt);
            food = clock(ctx, o.optLong("food", 0));
            diaper = clock(ctx, o.optLong("diaper", 0));
        } catch (Exception ignored) { }
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent open = PendingIntent.getActivity(ctx, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        for (int id : ids) {
            RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_nidito);
            v.setTextViewText(R.id.w_name, name);
            v.setTextViewText(R.id.w_sleep, sleep);
            v.setTextViewText(R.id.w_food, food);
            v.setTextViewText(R.id.w_diaper, diaper);
            v.setOnClickPendingIntent(R.id.w_root, open);
            mgr.updateAppWidget(id, v);
        }
    }
}
