package com.audiotracker.verses;

import android.view.Window;
import android.view.WindowManager;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.common.MapBuilder;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.UIManagerHelper;
import com.facebook.react.uimanager.ViewGroupManager;
import com.facebook.react.uimanager.events.RCTEventEmitter;
import com.facebook.react.views.modal.ReactModalHostView;

import java.util.Map;

/** Hosts the verse panel in a dialog above the input method window. */
public class VerseSheetHostManager extends ViewGroupManager<ReactModalHostView> {
    @Override
    public String getName() {
        return "VerseSheetHost";
    }

    @Override
    protected ReactModalHostView createViewInstance(ThemedReactContext context) {
        ReactModalHostView view = new ReactModalHostView(context);
        view.setTransparent(true);
        view.setAnimationType("slide");
        return view;
    }

    @Override
    protected void addEventEmitters(ThemedReactContext context, ReactModalHostView view) {
        view.setEventDispatcher(UIManagerHelper.getEventDispatcherForReactTag(context, view.getId()));
        view.setOnRequestCloseListener(dialog -> context.getJSModule(RCTEventEmitter.class)
                .receiveEvent(view.getId(), "topRequestClose", Arguments.createMap()));
        // React Native shows the dialog temporarily non-focusable, then clears
        // that flag. Set this before it gains focus so it stays above the IME.
        view.setOnShowListener(dialog -> {
            Window window = view.getDialog() != null ? view.getDialog().getWindow() : null;
            if (window != null) {
                window.addFlags(WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM);
                window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
            }
        });
    }

    @Override
    protected void onAfterUpdateTransaction(ReactModalHostView view) {
        super.onAfterUpdateTransaction(view);
        view.showOrUpdate();
    }

    @Override
    public void onDropViewInstance(ReactModalHostView view) {
        super.onDropViewInstance(view);
        view.onDropInstance();
    }

    @Override
    public Map<String, Object> getExportedCustomDirectEventTypeConstants() {
        return MapBuilder.of("topRequestClose", MapBuilder.of("registrationName", "onRequestClose"));
    }
}
