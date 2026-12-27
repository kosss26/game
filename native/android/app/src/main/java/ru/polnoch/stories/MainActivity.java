package ru.polnoch.stories;

import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.view.View;
import android.webkit.*;
import android.widget.*;
import android.graphics.BitmapFactory;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Beta Android shell with an independent, bundled offline bookshelf.
 * No Javascript bridge, no certificate exceptions, no web checkout in the native build.
 */
public class MainActivity extends Activity {
    private static final String[] SLUGS={"tihiy-chas","beliy-shum","severnoe-siyanie","petlya","ne-spitsya","otlozhennye"};
    private final Uri origin=Uri.parse(BuildConfig.POLNOCH_ORIGIN);
    private WebView web;
    private ScrollView shelf;
    private FrameLayout root;
    private boolean failed=false;
    private String currentUrl=BuildConfig.POLNOCH_ORIGIN+"/";
    private int dp(int px){return (int)(px*getResources().getDisplayMetrics().density+0.5f);}
    private boolean trusted(Uri uri){return "https".equals(uri.getScheme())&&origin.getHost().equalsIgnoreCase(uri.getHost())&&origin.getPort()==uri.getPort()&&uri.getUserInfo()==null;}
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        root=new FrameLayout(this);root.setBackgroundColor(Color.rgb(9,10,15));setContentView(root);
        web=new WebView(this);web.setBackgroundColor(Color.rgb(9,10,15));root.addView(web,new FrameLayout.LayoutParams(-1,-1));
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString()+" PolnochAndroid/1");
        settings.setSafeBrowsingEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest request){
                Uri uri=request.getUrl(); if(trusted(uri)){currentUrl=uri.toString();return false;}
                // All native payment channels remain disabled until a separately reviewed store SDK. 
                if("https".equals(uri.getScheme())&&("t.me".equals(uri.getHost())||"telegram.org".equals(uri.getHost()))&&request.hasGesture()){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception ignored){}
                }
                return true;
            }
            @Override public void onReceivedError(WebView v,WebResourceRequest request,WebResourceError error){if(request.isForMainFrame())showShelf();}
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest request,WebResourceResponse error){if(request.isForMainFrame()&&error.getStatusCode()>=400)showShelf();}
            @Override public void onReceivedSslError(WebView v,SslErrorHandler handler,android.net.http.SslError error){handler.cancel();showShelf();}
            @Override public void onPageFinished(WebView v,String url){if(!failed&&shelf!=null)shelf.setVisibility(View.GONE);}
        });
        shelf=new ScrollView(this);shelf.setFillViewport(true);shelf.setBackgroundColor(Color.rgb(9,10,15));root.addView(shelf,new FrameLayout.LayoutParams(-1,-1));
        LinearLayout list=new LinearLayout(this);list.setOrientation(LinearLayout.VERTICAL);list.setPadding(dp(18),dp(26),dp(18),dp(20));shelf.addView(list);
        TextView heading=text("☾  ПОЛНОЧЬ",25,0xffcfb9ff);list.addView(heading);
        list.addView(text("Истории всегда с вами",19,Color.WHITE));
        list.addView(text("Нет связи? Обложки и завязки доступны без сети. Синхронизация чтения и покупок возобновится после подключения.",15,0xffb5adc9));
        Button retry=new Button(this);retry.setText("Продолжить чтение");retry.setOnClickListener(v->open(currentUrl));list.addView(retry);
        for(String slug:SLUGS)try(InputStream input=getAssets().open(slug+"/story.json")){
            ByteArrayOutputStream buffer=new ByteArrayOutputStream();byte[] chunk=new byte[4096];int n;while((n=input.read(chunk))!=-1)buffer.write(chunk,0,n);JSONObject story=new JSONObject(new String(buffer.toByteArray(),StandardCharsets.UTF_8));JSONObject meta=story.optJSONObject("meta");
            LinearLayout card=new LinearLayout(this);card.setOrientation(LinearLayout.VERTICAL);card.setPadding(0,dp(18),0,dp(8));
            try(InputStream cover=getAssets().open(slug+"-320.webp")){ImageView art=new ImageView(this);art.setImageBitmap(BitmapFactory.decodeStream(cover));art.setScaleType(ImageView.ScaleType.CENTER_CROP);card.addView(art,new LinearLayout.LayoutParams(-1,dp(160)));}
            card.addView(text(story.optString("title"),21,Color.WHITE));
            card.addView(text(meta==null?"":meta.optString("tagline"),15,0xffb5adc9));
            Button more=new Button(this);more.setText("Открыть историю");more.setOnClickListener(v->open(BuildConfig.POLNOCH_ORIGIN+"/launch/"+slug));card.addView(more);list.addView(card);
        }catch(Exception ignored){}
        shelf.setVisibility(View.GONE);open(currentUrl);
    }
    private TextView text(String value,int size,int color){TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(color);t.setPadding(0,dp(8),0,dp(8));return t;}
    private void showShelf(){failed=true;shelf.setVisibility(View.VISIBLE);web.setVisibility(View.GONE);}
    private void open(String url){if(!trusted(Uri.parse(url)))return;failed=false;currentUrl=url;shelf.setVisibility(View.GONE);web.setVisibility(View.VISIBLE);web.loadUrl(url);}
    @Override public void onBackPressed(){if(shelf.getVisibility()==View.VISIBLE){super.onBackPressed();}else if(web.canGoBack())web.goBack();else showShelf();}
    @Override protected void onDestroy(){web.destroy();super.onDestroy();}
}
