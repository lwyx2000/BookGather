import React, { useEffect } from "react";
import { Route, Switch, HashRouter, Redirect } from "react-router-dom";
import Manager from "../pages/manager";
import Login from "../pages/login";
import HtmlReader from "../pages/reader";
import _Redirect from "../pages/redirect";
import i18n from "../i18n";
import { ConfigService } from "../assets/lib/kookit-extra-browser.min";
import { getAuthToken } from "../services/auth";

/** 需要登录的路由：没登录统一回登录页 */
const Guard = ({ component: Comp, ...rest }: any) => (
  <Route
    {...rest}
    render={(props) =>
      getAuthToken() ? (
        <Comp {...props} />
      ) : (
        <Redirect
          to={{ pathname: "/login", state: { from: props.location } }}
        />
      )
    }
  />
);

const Router = () => {
  useEffect(() => {
    const lng = ConfigService.getReaderConfig("lang");

    if (lng) {
      if (lng === "zh" || lng === "cht" || lng === "zhTW" || lng === "zhMO" || lng === "en") {
        i18n.changeLanguage(lng === "en" ? "en" : "zhCN");
      } else {
        i18n.changeLanguage("zhCN");
      }
    } else {
      if (navigator.language.startsWith("zh")) {
        i18n.changeLanguage("zhCN");
        ConfigService.setReaderConfig("lang", "zhCN");
      } else {
        i18n.changeLanguage("zhCN");
        ConfigService.setReaderConfig("lang", "zhCN");
      }
    }
  }, []);
  return (
    <HashRouter>
      <Switch>
        <Guard component={Manager} path="/manager" />
        <Route component={Login} path="/login" />
        <Guard component={HtmlReader} path="/epub" />
        <Guard component={HtmlReader} path="/mobi" />
        <Guard component={HtmlReader} path="/cbr" />
        <Guard component={HtmlReader} path="/cbt" />
        <Guard component={HtmlReader} path="/cbz" />
        <Guard component={HtmlReader} path="/cb7" />
        <Guard component={HtmlReader} path="/azw3" />
        <Guard component={HtmlReader} path="/azw" />
        <Guard component={HtmlReader} path="/txt" />
        <Guard component={HtmlReader} path="/docx" />
        <Guard component={HtmlReader} path="/md" />
        <Guard component={HtmlReader} path="/fb2" />
        <Guard component={HtmlReader} path="/html" />
        <Guard component={HtmlReader} path="/htm" />
        <Guard component={HtmlReader} path="/xml" />
        <Guard component={HtmlReader} path="/xhtml" />
        <Guard component={HtmlReader} path="/mhtml" />
        <Guard component={HtmlReader} path="/href" />
        <Guard component={HtmlReader} path="/pdf" />
        <Route component={_Redirect} path="/" />
      </Switch>
    </HashRouter>
  );
};

export default Router;
